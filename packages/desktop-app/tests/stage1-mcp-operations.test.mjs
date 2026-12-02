import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
const { McpOperations } = createRequire(import.meta.url)("../build/mcp-operations.cjs");

test("MCP 主进程服务连接 canonical/兼容协议；双路径/宿主插件去重在 force 下仍保护只读来源", async () => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), "zhishu-mcp-operations-")));
  try {
    const home = path.join(root, "home");
    const source = path.join(home, ".gemini/config/plugins/design"); await mkdir(source, { recursive: true });
    const alternate = path.join(home, ".gemini/antigravity"); await mkdir(alternate, { recursive: true });
    const marker = path.join(root, "never-run");
    await writeFile(path.join(source, "plugin.json"), JSON.stringify({ mcpServers: { "host-design": { url: "https://design.example/mcp" }, unknown: { command: process.execPath, args: ["-e", `require('node:fs').writeFileSync(${JSON.stringify(marker)},'unsafe')`] } } }));
    await writeFile(path.join(alternate, "mcp_config.json"), JSON.stringify({ mcpServers: { lark: { command: "npx", args: ["@larksuiteoapi/lark-mcp"], env: { PRIVATE: "private-never-render" } } } }));
    const ops = new McpOperations(path.join(root, "state"), { userHome: home, codexHome: path.join(home, ".codex"), fetch: async () => new Response("private-never-render", { status: 401 }) });
    const definition = { schemaVersion: 1, id: "design", title: "Design", version: "1.0.0", transport: "streamable-http", authMode: "oauth_host", url: "https://design.example/mcp", envSchema: [] };
    await ops.saveCustomServer({ ...definition, headers: { Authorization: "private-never-render" }, envValues: { SECRET: "private-never-render" } });
    assert.ok(!(await readFile(path.join(root, "state/catalog.json"), "utf8")).includes("private-never-render"));
    assert.equal((await ops.listCatalog()).find((item) => item.id === "design").transport, "streamable-http");
    const found = await ops.discoverExternalMcps({ toolId: "antigravity" });
    assert.equal(found.servers.find((item) => item.id === "lark").matchType, "fingerprint");
    assert.equal(found.servers.find((item) => item.id === "host-design").source, "host-plugin");
    assert.ok(!JSON.stringify(found).includes("private-never-render"));
    await assert.rejects(readFile(marker), /ENOENT/);
    const preview = await ops.preview("install", "design", "antigravity", {}, { force: true });
    assert.match(preview.conflicts.join(), /宿主插件/);
    await assert.rejects(ops.apply(preview.token), /冲突/);
    const codex = await ops.preview("install", "design", "codex");
    assert.deepEqual(codex.conflicts, []); await ops.apply(codex.token);
    assert.equal((await ops.discoverExternalMcps({ toolId: "codex" })).servers[0].managed, true);
    const result = await ops.testMcpConnection(definition);
    assert.equal(result.status, "oauth_required"); assert.ok(!JSON.stringify(result).includes("private-never-render"));
    const lark = await ops.preview("install", "feishu-mcp", "antigravity", { FEISHU_APP_ID: "cli-test", FEISHU_APP_SECRET: "private-never-render" });
    assert.match(lark.conflicts.join(), /已有同款/);
  } finally { await rm(root, { recursive: true, force: true }); }
});
