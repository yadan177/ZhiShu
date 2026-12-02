import assert from "node:assert/strict";
import test from "node:test";
import { loadRendererModule } from "./renderer-logic-helper.mjs";
const { buildCommandItems, filterCommands, nextCommandIndex } = await loadRendererModule("command-data.ts");
const docs = [{ slug: "03-MCP接入与安全边界", filename: "03-MCP接入与安全边界.md", title: "MCP 接入与安全边界", summary: "认证与运行时", keywords: ["OAuth", "stdio"] }];
const items = buildCommandItems([{ root: "/work/K12 Chemistry" }, { root: "C:\\Projects\\WebPortal" }], docs);

test("命令包含五模块、已登记项目、产品文档、三态外观和快捷操作", () => {
  assert.deepEqual(items.filter((item) => item.group === "主模块").map((item) => item.action.view), ["overview", "projects", "assets", "tools", "evolution"]);
  assert.deepEqual(items.filter((item) => item.action.kind === "theme").map((item) => item.action.mode), ["system", "light", "dark"]);
  assert.equal(new Set(items.map((item) => item.id)).size, items.length);
  assert.ok(items.some((item) => item.action.kind === "check-update")); assert.ok(items.some((item) => item.action.kind === "guide"));
});
test("中文、项目完整路径、多词与大小写过滤；空查询稳定返回全部命令", () => {
  assert.deepEqual(filterCommands(items, "  "), items);
  assert.equal(filterCommands(items, "  k12  CHEMISTRY ")[0].action.root, "/work/K12 Chemistry");
  assert.equal(filterCommands(items, "c:\\projects")[0].label, "WebPortal");
  assert.equal(filterCommands(items, "mcp oauth")[0].action.slug, docs[0].slug);
  assert.equal(filterCommands(items, "深色")[0].action.mode, "dark");
  assert.equal(filterCommands(items, "mcp 不存在").length, 0);
  assert.equal(filterCommands(items, "<script>").length, 0);
});
test("全文结果无需在目录摘要中重复关键词，仍可打开准确 slug", () => {
  const result = filterCommands(items, "只在正文的词", [docs[0].slug]);
  assert.equal(result.length, 1); assert.deepEqual(result[0].action, { kind: "doc", slug: docs[0].slug });
});
test("键盘上下循环、Home/End 与空结果均有确定选择", () => {
  assert.equal(nextCommandIndex(0, "ArrowUp", 3), 2); assert.equal(nextCommandIndex(2, "ArrowDown", 3), 0);
  assert.equal(nextCommandIndex(1, "Home", 3), 0); assert.equal(nextCommandIndex(0, "End", 3), 2);
  assert.equal(nextCommandIndex(0, "ArrowDown", 0), -1);
});
