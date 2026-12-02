import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { loadRendererModule } from "./renderer-logic-helper.mjs";

const { McpOperations } = createRequire(import.meta.url)("../build/mcp-operations.cjs");

const overview = await loadRendererModule("overview-data.ts");
const mcpUi = await loadRendererModule("mcp-ui-data.ts");

test("M0 总览在零项目且零已装插件时启用首次引导，完成任一项即切回常态（AC-11.15）", () => {
  const baseTools = [
    { id: "codex", name: "OpenAI Codex", available: true, statusLabel: "可用", displayPath: "~/.codex", paths: [], capabilities: ["rules", "plugin", "skill", "mcp"], counts: { plugins: 0, skills: 0, mcps: 0 } },
  ];
  const empty = overview.buildOverviewSummary({
    projects: [],
    sources: [],
    installedAssets: [],
    installedMcps: [],
    tools: baseTools,
    snapshotLoaded: true,
  });
  assert.equal(empty.zeroState, true);

  const withProject = overview.buildOverviewSummary({
    projects: [{ root: "/tmp/demo", addedAt: "2026-12-02", status: { root: "/tmp/demo", installed: true, valid: true, rulepacks: ["common"], targets: ["codex"], interruptedTransactions: [], detection: { root: "/tmp/demo", stacks: [] }, recommendedRulepacks: ["common"], issues: [] } }],
    sources: [],
    installedAssets: [],
    installedMcps: [],
    tools: baseTools,
    snapshotLoaded: true,
  });
  assert.equal(withProject.zeroState, false);
  assert.equal(withProject.healthyProjects, 1);

  const withPluginOnly = overview.buildOverviewSummary({
    projects: [],
    sources: [],
    installedAssets: [{ id: "plugin-zhishu-product-pm", title: "产品经理", kind: "capability-plugin", version: "2.2.0", sourceKey: "zhishu-product-pm@2.2.0", destination: "/tmp/p", target: { ideId: "codex" }, issues: [], recognition: "files-verified", runtimeVerified: false }],
    installedMcps: [],
    tools: baseTools,
    snapshotLoaded: true,
  });
  assert.equal(withPluginOnly.zeroState, false);
  assert.equal(withPluginOnly.installedPluginsCount, 1);
});

test("M2/M3 插件一键更新计数按套聚合、排除漂移与私有导入、严格遵守单终端作用域（AC-11.1/2/3）", () => {
  const sources = [
    { kind: "capability-plugin", key: "zhishu-product-pm@2.3.0", name: "zhishu-product-pm", version: "2.3.0", title: "产品经理", author: "ZhiShu", license: "MIT", sourceRoot: "", skills: [], files: [], sourceDigest: "sha256:" + "a".repeat(64), runtimeDependencies: [], delivery: "unsupported", preset: true },
    { kind: "capability-plugin", key: "zhishu-ui-design@2.3.0", name: "zhishu-ui-design", version: "2.3.0", title: "UI 设计", author: "ZhiShu", license: "MIT", sourceRoot: "", skills: [], files: [], sourceDigest: "sha256:" + "b".repeat(64), runtimeDependencies: [], delivery: "unsupported", preset: true },
    { kind: "capability-plugin", key: "private-plugin@2.0.0", name: "private-plugin", version: "2.0.0", title: "私有插件", author: "User", license: "MIT", sourceRoot: "", skills: [], files: [], sourceDigest: "sha256:" + "c".repeat(64), runtimeDependencies: [], delivery: "unsupported", preset: false },
  ];
  const tools = [
    { id: "codex", name: "OpenAI Codex", available: true, statusLabel: "可用", displayPath: "", paths: [], capabilities: ["plugin"], counts: { plugins: 2, skills: 0, mcps: 0 } },
    { id: "antigravity", name: "Antigravity", available: true, statusLabel: "可用", displayPath: "", paths: [], capabilities: ["plugin"], counts: { plugins: 2, skills: 0, mcps: 0 } },
  ];
  const installed = [
    // 同一官方插件装在 Codex + Antigravity：跨端按 1 套插件、2 处目标计数
    { id: "plugin-zhishu-product-pm", title: "产品经理", kind: "capability-plugin", version: "2.2.0", sourceKey: "zhishu-product-pm@2.2.0", destination: "", target: { ideId: "codex" }, issues: [], recognition: "files-verified", runtimeVerified: false },
    { id: "plugin-zhishu-product-pm", title: "产品经理", kind: "capability-plugin", version: "2.2.0", sourceKey: "zhishu-product-pm@2.2.0", destination: "", target: { ideId: "antigravity" }, issues: [], recognition: "files-verified", runtimeVerified: false },
    // 存在漂移的官方插件：自动跳过，计入 driftedCount
    { id: "plugin-zhishu-ui-design", title: "UI 设计", kind: "capability-plugin", version: "2.2.0", sourceKey: "zhishu-ui-design@2.2.0", destination: "", target: { ideId: "codex" }, issues: ["文件已被本地修改"], recognition: "files-verified", runtimeVerified: false },
    // 私有插件：排除在官方一键更新之外
    { id: "plugin-private-plugin", title: "私有插件", kind: "capability-plugin", version: "1.0.0", sourceKey: "private-plugin@1.0.0", destination: "", target: { ideId: "antigravity" }, issues: [], recognition: "files-verified", runtimeVerified: false },
  ];

  const all = overview.summarizeUpdatableOfficialPlugins(sources, installed, tools);
  assert.deepEqual(all, { pluginCount: 1, targetCount: 2, driftedCount: 1 });

  const codexOnly = overview.summarizeUpdatableOfficialPlugins(sources, installed, tools, "codex");
  assert.deepEqual(codexOnly, { pluginCount: 1, targetCount: 1, driftedCount: 1 });

  const agOnly = overview.summarizeUpdatableOfficialPlugins(sources, installed, tools, "antigravity");
  assert.deepEqual(agOnly, { pluginCount: 1, targetCount: 1, driftedCount: 0 });
});

test("M2-S03/S03a MCP 协议收敛、外部指纹与宿主插件优先拦截、环境变量引用预填（AC-11.8/9/11）", () => {
  assert.equal(mcpUi.formatMcpTransport("stdio"), "stdio");
  assert.equal(mcpUi.formatMcpTransport("streamable-http"), "Streamable HTTP");
  assert.equal(mcpUi.formatMcpTransport("http"), "Streamable HTTP");

  const external = [
    { id: "lark", toolId: "antigravity", source: "config", sourcePath: "~/.gemini/antigravity/mcp_config.json", transport: "stdio", managed: false, readonly: true, matches: [{ definitionId: "feishu-mcp", matchType: "fingerprint" }], envKeys: [], headerKeys: [] },
    { id: "figma_figma", toolId: "antigravity", source: "host-plugin", sourcePath: "~/.gemini/config/plugins/figma/plugin.json", pluginId: "figma", transport: "streamable-http", managed: false, readonly: true, matches: [{ definitionId: "figma-remote", matchType: "fingerprint" }], envKeys: [], headerKeys: [] },
  ];
  const tools = [
    { id: "antigravity", name: "Antigravity", available: true, statusLabel: "可用", displayPath: "", paths: [], capabilities: ["mcp"], counts: { plugins: 0, skills: 0, mcps: 0 } },
    { id: "codex", name: "OpenAI Codex", available: true, statusLabel: "可用", displayPath: "", paths: [], capabilities: ["mcp"], counts: { plugins: 0, skills: 0, mcps: 0 } },
  ];

  const feishuHit = mcpUi.findExternalMatchForTool("feishu-mcp", "antigravity", external);
  assert.equal(feishuHit?.record.id, "lark");
  assert.equal(feishuHit?.isHostPlugin, false);
  // Antigravity 已有外部 lark，自动避让选择 Codex
  assert.equal(mcpUi.pickDefaultMcpTool("feishu-mcp", [], external, tools), "codex");

  const figmaHit = mcpUi.findExternalMatchForTool("figma-remote", "antigravity", external);
  assert.equal(figmaHit?.isHostPlugin, true);
  assert.equal(mcpUi.pickDefaultMcpTool("figma-remote", [], external, tools), "codex");

  const refValues = mcpUi.defaultEnvValuesForMode(
    {
      schemaVersion: 1,
      id: "feishu-mcp",
      title: "飞书 MCP",
      version: "1.0.0",
      transport: "stdio",
      envSchema: [
        { key: "FEISHU_APP_ID", label: "App ID", required: true },
        { key: "FEISHU_APP_SECRET", label: "App Secret", required: true, secret: true },
      ],
    },
    "env_ref",
  );
  assert.deepEqual(refValues, { FEISHU_APP_ID: "FEISHU_APP_ID", FEISHU_APP_SECRET: "FEISHU_APP_SECRET" });

  // 外部 MCP 分组、精简路径、中性来源标签与参数计数摘要（不平铺长环境变量名）
  assert.equal(mcpUi.formatShortMcpTransport("streamable-http"), "HTTP");
  assert.equal(mcpUi.formatCompactPath("/Users/demo/.codex/config.toml"), "~/.codex/config.toml");
  assert.equal(mcpUi.formatExternalMcpSource({ source: "config" }), "手动配置");
  assert.equal(mcpUi.formatExternalMcpSource({ source: "host-plugin", pluginId: "figma" }), "figma 插件自带");
  assert.deepEqual(mcpUi.formatExternalMcpParamSummary({ envKeys: ["A", "B", "C"], headerKeys: ["Authorization"] }), {
    label: "4 项参数",
    title: "A, B, C, Authorization",
  });
  assert.deepEqual(mcpUi.formatExternalMcpParamSummary({ envKeys: [], headerKeys: [] }), {});
  const grouped = mcpUi.groupExternalMcpsByTool([
    { id: "node_repl", toolId: "codex", source: "config", sourcePath: "/Users/demo/.codex/config.toml", transport: "stdio", managed: false, readonly: true, matches: [], envKeys: ["A", "B"], headerKeys: [] },
    { id: "chemistry-test", toolId: "antigravity", source: "config", sourcePath: "/Users/demo/.gemini/config/mcp_config.json", transport: "stdio", managed: false, readonly: true, matches: [], envKeys: [], headerKeys: [] },
    { id: "feishu-openapi", toolId: "antigravity", source: "host-plugin", sourcePath: "/Users/demo/.gemini/config/plugins/feishu/mcp_config.json", pluginId: "feishu", transport: "stdio", managed: false, readonly: true, matches: [{ definitionId: "feishu-mcp", matchType: "fingerprint" }], matchedDefinitionId: "feishu-mcp", matchType: "fingerprint", envKeys: ["PATH"], headerKeys: [] },
  ]);
  assert.equal(grouped.length, 2);
  assert.equal(grouped[0].toolId, "codex");
  assert.equal(grouped[0].pathSummary, "~/.codex/config.toml");
  assert.equal(grouped[1].toolId, "antigravity");
  assert.equal(grouped[1].pathSummary, "~/.gemini/config/...");
  assert.equal(grouped[1].items[0].id, "feishu-openapi");
});

test("内置预设飞书 MCP 支持通过 credentialMode=env_ref 零明文落盘写入（AC-11.11）", async () => {
  const dir = await realpath(await mkdtemp(path.join(os.tmpdir(), "zhishu-stage3-mcp-")));
  try {
    const ops = new McpOperations(path.join(dir, "state"), {
      userHome: path.join(dir, "home"),
      codexHome: path.join(dir, "home", ".codex"),
      legacyReceiptDirs: [],
    });
    const preview = await ops.preview(
      "install",
      "feishu-mcp",
      "codex",
      { FEISHU_APP_ID: "FEISHU_APP_ID", FEISHU_APP_SECRET: "FEISHU_APP_SECRET" },
      { credentialMode: "env_ref" },
    );
    assert.equal(preview.conflicts.length, 0);
    assert.match(preview.maskedAfter, /env_vars = \["FEISHU_APP_ID", "FEISHU_APP_SECRET"\]/);
    await ops.apply(preview.token);
    const written = await readFile(path.join(dir, "home", ".codex", "config.toml"), "utf8");
    assert.match(written, /env_vars = \["FEISHU_APP_ID", "FEISHU_APP_SECRET"\]/);
    assert.doesNotMatch(written, /\[mcp_servers\.feishu-mcp\.env\]/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
