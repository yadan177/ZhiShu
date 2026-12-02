import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFile, readdir } from "node:fs/promises";
import { loadRendererModule } from "./renderer-logic-helper.mjs";
const { parseMarkdown, parseInline, resolveDocLink, splitTableRow } = await loadRendererModule("markdown.ts");
const { MarkdownContent } = await loadRendererModule("MarkdownContent.tsx");
const { docForAi, docDestinations, docsApiFrom } = await loadRendererModule("docs-data.ts");
const render = (markdown) => renderToStaticMarkup(React.createElement(MarkdownContent, { blocks: parseMarkdown(markdown), currentSlug: "01-start", allowedSlugs: ["01-start", "03-MCP"], onLink() {} }));

test("Markdown 覆盖标题、段落、表格、嵌套列表、引用、行内与 fenced 代码", () => {
  const blocks = parseMarkdown("# 标题\n\n正文 `code` 与 **重点**。\n\n## 章节\n### 小节\n\n| 字段 | 值 |\n| --- | --- |\n| id | `x` |\n\n1. 第一项\n   - 子项\n2. 第二项\n\n> 引用\n> 继续\n\n```ts\nconst x = 1;\n```\n");
  assert.deepEqual(blocks.map((item) => item.type), ["heading", "paragraph", "heading", "heading", "table", "list", "quote", "code"]);
  assert.equal(blocks[5].ordered, true); assert.equal(blocks[5].items.length, 2); assert.equal(blocks[5].items[0][1].type, "list");
  assert.deepEqual(blocks[4].rows, [["id", "`x`"]]); assert.equal(blocks.at(-1).text, "const x = 1;");
  assert.ok(parseInline("正文 `code` 与 **重点**。").some((item) => item.type === "strong"));
  assert.match(render("```ts\nconst x = 1;\n```"), /复制代码/);
});
test("重复标题生成唯一锚点、表格保留 escaped pipe 与代码内 pipe，未闭合代码仍为文本", () => {
  assert.deepEqual(parseMarkdown("## 相同\n## 相同").map((item) => item.id), ["相同", "相同-1"]);
  assert.deepEqual(splitTableRow("| a\\|b | `x|y` |"), ["a\\|b", "`x|y`"]);
  assert.deepEqual(parseMarkdown("~~~sh\necho '<script>'")[0], { type: "code", language: "sh", text: "echo '<script>'" });
});
test("不生成原始 HTML/图片/危险 URL DOM，React 文本转义覆盖正文与代码", () => {
  const html = render('<img src=x onerror=alert(1)>\n\n<script>alert(1)</script>\n\n[x](javascript:alert) [data](data:text/html,test) ![img](file:///etc/passwd)\n\n`<svg onload=alert()>`\n\n```html\n<script>evil</script>\n```');
  assert.doesNotMatch(html, /<(script|img|iframe)\b/);
  assert.doesNotMatch(html, /<(?:svg|img)[^>]*\s(?:onload|onerror)=/);
  assert.equal((html.match(/<svg\b/g) ?? []).length, 1); // 唯一 SVG 是组件自带的复制图标。
  assert.doesNotMatch(html, /href="(?:javascript|data|file):/);
  assert.match(html, /&lt;script&gt;/); assert.match(html, /&lt;img/);
});
test("文档跳转仅解析白名单相对章节与本文锚点，拒绝路径穿越和协议变体", () => {
  const allowed = ["01-start", "03-MCP"];
  assert.deepEqual(resolveDocLink("./03-MCP.md#安全", "01-start", allowed), { slug: "03-MCP", anchor: "安全" });
  assert.deepEqual(resolveDocLink("#章节", "01-start", allowed), { slug: "01-start", anchor: "章节" });
  for (const href of ["javascript:alert(1)", "https://example.com", "//example.com", "file:///etc/passwd", "../03-MCP.md", "%2e%2e%2f03-MCP.md", ".%5c03-MCP.md", "unknown.md", "03-MCP.md?x=1", "java%0ascript:alert", "%zz"]) assert.equal(resolveDocLink(href, "01-start", allowed), undefined, href);
  assert.match(render("[章节](03-MCP.md#安全)"), /href="#安全"/);
});
test("复制给 AI 保留完整 Markdown 与真实源路径，MCP 与进化章直达正确目标", () => {
  const markdown = "# 章节\n\n```sh\necho test\n```";
  assert.equal(docForAi({ markdown, localPath: "/home/u/.zhishu/docs/03-MCP.md" }), `${markdown}\n\n---\n本机源路径：/home/u/.zhishu/docs/03-MCP.md\n`);
  assert.equal(docDestinations("03-MCP")[0].assetTab, "mcp"); assert.equal(docDestinations("05-经验")[0].guide, true);
});
test("文档最小接口只委托四个白名单方法", async () => {
  const calls = [];
  const api = docsApiFrom(new Proxy({}, { get(_target, name) { assert.ok(["listDocs", "readDoc", "searchDocs", "openDocsWindow"].includes(name)); return async (...args) => calls.push([name, ...args]); } }));
  await api.listDocs(); await api.readDoc("03-MCP"); await api.searchDocs("OAuth"); await api.openDocsWindow("03-MCP");
  assert.deepEqual(calls.map((call) => call[0]), ["listDocs", "readDoc", "searchDocs", "openDocsWindow"]);
  assert.deepEqual(Object.keys(api), ["listDocs", "readDoc", "searchDocs", "openDocsWindow"]);
});
test("仓库内置五篇手册均可解析，保留所有正文标题和真实表格", async () => {
  const dir = new URL("../../../项目文档/产品文档/官方产品文档/", import.meta.url);
  // tests 位于 packages/desktop-app/tests，向上三级到仓库根。
  const files = (await readdir(dir)).filter((name) => /^0[1-5]-.+\.md$/.test(name));
  assert.equal(files.length, 5);
  for (const filename of files) {
    const source = await readFile(new URL(filename, dir), "utf8");
    const body = source.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "");
    const blocks = parseMarkdown(body);
    assert.equal(blocks.filter((block) => block.type === "heading").length, (body.match(/^#{1,6}\s/gm) ?? []).length, filename);
    assert.ok(blocks.length > 3, filename); assert.doesNotThrow(() => render(body));
  }
});
