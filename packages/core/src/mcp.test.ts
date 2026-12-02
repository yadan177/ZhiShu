import assert from "node:assert/strict";
import { chmod, lstat, mkdtemp, mkdir, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { FEISHU_MCP_PRESET, McpConfigEngine, assertMcpServerDefinition, checkStdioRuntime, discoverExternalMcps, testMcpConnection, maskSecretValue, type McpServerDefinition } from "./mcp.js";

test("maskSecretValue 严格脱敏密钥并只保留末尾 4 位", () => {
  assert.equal(maskSecretValue("secret-value-3f9a"), "••••3f9a");
  assert.equal(maskSecretValue("1234"), "••••");
  assert.equal(maskSecretValue("ab"), "••••");
  assert.equal(maskSecretValue(""), "");
});

test("Streamable HTTP/旧 http、免认证与宿主 OAuth 保持兼容；环境变量引用不落盘密钥", async () => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), "zhishu-mcp-auth-")));
  try {
    const targets = { antigravity: path.join(root, "ag/mcp.json"), codex: path.join(root, "codex/config.toml") };
    const engine = new McpConfigEngine(path.join(root, "receipts"), targets);
    const remote: McpServerDefinition = { schemaVersion: 1, id: "remote", title: "Remote", version: "1.0.0", transport: "streamable-http", url: "https://mcp.example/mcp", authMode: "oauth_host", envSchema: [{ key: "Authorization", label: "Token", required: true }] };
    assert.throws(() => assertMcpServerDefinition({ ...remote, transport: "sse" }), /传输/);
    for (const toolId of ["antigravity", "codex"] as const) {
      const oauth = await engine.preview("install", toolId, remote, { Authorization: "never-persist-oauth-token" });
      assert.deepEqual(oauth.conflicts, []);
      await engine.apply(oauth.token);
      assert.ok(!(await readFile(targets[toolId], "utf8")).includes("never-persist-oauth-token"));
      const none = await engine.preview("update", toolId, { ...remote, transport: "http", authMode: "none" });
      await engine.apply(none.token);
      const ref = await engine.preview("update", toolId, { ...remote, authMode: "http_header", credentialMode: "env_ref" }, { Authorization: "REMOTE_TOKEN" });
      assert.deepEqual(ref.conflicts, []);
      assert.match(ref.maskedAfter, /REMOTE_TOKEN/);
      await engine.apply(ref.token);
      const written = await readFile(targets[toolId], "utf8");
      assert.match(written, toolId === "codex" ? /bearer_token_env_var = "REMOTE_TOKEN"/ : /\$\{REMOTE_TOKEN\}/);
      assert.deepEqual((await engine.list()).find((item) => item.toolId === toolId)?.issues, []);
      await assert.rejects(engine.preview("update", toolId, { ...remote, authMode: "http_header", credentialMode: "env_ref" }, { Authorization: "raw-secret-with-dashes" }), /变量名/);
      if (process.platform !== "win32") assert.equal((await lstat(targets[toolId])).mode & 0o777, 0o600);
    }
    for (const toolId of ["antigravity", "codex"] as const) {
      const definition = { ...FEISHU_MCP_PRESET, credentialMode: "env_ref" as const };
      const ref = await engine.preview("install", toolId, definition);
      await engine.apply(ref.token);
      const written = await readFile(targets[toolId], "utf8");
      assert.match(written, toolId === "codex" ? /env_vars = \["FEISHU_APP_ID", "FEISHU_APP_SECRET"\]/ : /\$\{FEISHU_APP_SECRET\}/);
    }
    const headerRef = { ...remote, id: "header-ref", authMode: "http_header" as const, credentialMode: "env_ref" as const, envSchema: [{ key: "X-API-Key", label: "Key", required: true }] };
    const preview = await engine.preview("install", "codex", headerRef, { "X-API-Key": "SERVICE_KEY" });
    await engine.apply(preview.token);
    assert.match(await readFile(targets.codex, "utf8"), /\[mcp_servers.header-ref.env_http_headers\]\n"X-API-Key" = "SERVICE_KEY"/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("双源与宿主插件扫描：同名/包指纹/规范化 URL 匹配，受管标记且任何原始凭据均不返回", async () => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), "zhishu-mcp-discovery-")));
  try {
    const secret = "private-value-never-render";
    const config = path.join(root, ".gemini/config/mcp_config.json");
    const alternate = path.join(root, ".gemini/antigravity/mcp_config.json");
    const codex = path.join(root, ".codex/config.toml");
    const plugin = path.join(root, ".gemini/config/plugins/design");
    for (const directory of [path.dirname(config), path.dirname(alternate), path.dirname(codex), plugin]) await mkdir(directory, { recursive: true });
    await writeFile(config, JSON.stringify({ mcpServers: { lark: { command: "npx", args: ["@larksuiteoapi/lark-mcp@1.0.0", secret], env: { APP: secret } }, "feishu-mcp": { command: "npx" } } }));
    await writeFile(alternate, JSON.stringify({ mcpServers: { alternate: { serverUrl: "https://MCP.example:443/mcp/", headers: { Authorization: secret } }, "tenant-other": { url: "https://mcp.example/mcp?tenant=blue" } } }));
    await writeFile(codex, `[mcp_servers.'lark-custom'] # comment\ncommand = 'npx'\nargs = [\n '@larksuiteoapi/lark-mcp',\n '${secret}'\n]\n[mcp_servers.'lark-custom'.env]\nAPP = '${secret}'\n[mcp_servers.remote]\nurl = "https://mcp.example/mcp"\n`);
    await writeFile(path.join(plugin, "plugin.json"), JSON.stringify({ mcpServers: "./.mcp.json" }));
    await writeFile(path.join(plugin, ".mcp.json"), JSON.stringify({ mcpServers: { figma: { url: `https://mcp.example/mcp?token=${secret}` } } }));
    const before = await lstat(config);
    const remote: McpServerDefinition = { schemaVersion: 1, id: "remote", title: "Remote", version: "1.0.0", transport: "streamable-http", url: "https://mcp.example/mcp", authMode: "none", envSchema: [] };
    const result = await discoverExternalMcps({ userHome: root, catalog: [remote, { ...remote, id: "tenant", url: "https://mcp.example/mcp?tenant=red" }], managed: [{ id: "feishu-mcp", toolId: "antigravity" }] });
    assert.deepEqual(result.issues, []);
    assert.equal(result.servers.length, 7);
    assert.equal(result.servers.find((item) => item.id === "lark")?.matchType, "fingerprint");
    assert.equal(result.servers.find((item) => item.id === "feishu-mcp")?.managed, true);
    assert.equal(result.servers.find((item) => item.id === "feishu-mcp")?.matchType, "same-id");
    assert.equal(result.servers.find((item) => item.id === "alternate")?.matchedDefinitionId, "remote");
    assert.deepEqual(result.servers.find((item) => item.id === "tenant-other")?.matches, []);
    assert.equal(result.servers.filter((item) => item.source === "host-plugin").length, 1);
    assert.ok(!JSON.stringify(result).includes(secret));
    assert.ok(!JSON.stringify(result).includes("@larksuiteoapi/lark-mcp"));
    assert.equal((await lstat(config)).mtimeMs, before.mtimeMs);
    assert.ok((await discoverExternalMcps({ userHome: root, toolId: "codex" })).servers.every((item) => item.toolId === "codex"));
    await writeFile(alternate, `{ "headers": "${secret}" broken`);
    const broken = await discoverExternalMcps({ userHome: root });
    assert.equal(broken.issues.length, 1);
    assert.ok(!JSON.stringify(broken).includes(secret));
    if (process.platform !== "win32") {
      await rm(config); await symlink(alternate, config);
      assert.ok((await discoverExternalMcps({ userHome: root })).issues.length >= 2);
    }
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("Antigravity 宿主插件兼容 mcp_config.json 与 mcp.json 去重，拒绝越界或非清单引用", async () => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), "zhishu-mcp-plugin-manifest-")));
  try {
    const figma = path.join(root, ".gemini/config/plugins/figma");
    const feishu = path.join(root, ".gemini/config/plugins/feishu");
    await mkdir(figma, { recursive: true });
    await mkdir(feishu, { recursive: true });
    // plugin.json 指向可选的相对子目录 mcp_config.json（不存在时安全跳过），同时根目录存在 mcp_config.json 与 mcp.json 同名声明应去重保留前者
    await writeFile(path.join(figma, "plugin.json"), JSON.stringify({ name: "figma", mcpServers: "./.antigravity-plugin/mcp_config.json" }));
    await writeFile(path.join(figma, "mcp_config.json"), JSON.stringify({ mcpServers: { figma: { serverUrl: "https://mcp.figma.com/mcp" } } }));
    await writeFile(path.join(figma, "mcp.json"), JSON.stringify({ mcpServers: { figma: { serverUrl: "https://mcp.figma.com/mcp" } } }));
    await writeFile(path.join(feishu, "plugin.json"), JSON.stringify({ name: "feishu" }));
    await writeFile(path.join(feishu, "mcp_config.json"), JSON.stringify({ mcpServers: { "feishu-openapi": { command: "npx", args: ["-y", "@larksuiteoapi/lark-mcp", "mcp"] } } }));

    const result = await discoverExternalMcps({ userHome: root, toolId: "antigravity" });
    assert.deepEqual(result.issues, []);
    assert.equal(result.servers.length, 2);
    const figmaEntry = result.servers.find((item) => item.id === "figma");
    assert.equal(figmaEntry?.source, "host-plugin");
    assert.equal(figmaEntry?.pluginId, "figma");
    assert.equal(figmaEntry?.transport, "streamable-http");
    assert.ok(figmaEntry?.sourcePath.endsWith("mcp_config.json"));
    const feishuEntry = result.servers.find((item) => item.id === "feishu-openapi");
    assert.equal(feishuEntry?.source, "host-plugin");
    assert.equal(feishuEntry?.matchedDefinitionId, "feishu-mcp");
    assert.equal(feishuEntry?.matchType, "fingerprint");

    // 越界路径和非允许清单文件名仍必须拦截报错
    const unsafeTraversal = path.join(root, ".gemini/config/plugins/bad-path");
    const unsafeName = path.join(root, ".gemini/config/plugins/bad-name");
    await mkdir(unsafeTraversal, { recursive: true });
    await mkdir(unsafeName, { recursive: true });
    await writeFile(path.join(unsafeTraversal, "plugin.json"), JSON.stringify({ name: "bad-path", mcpServers: "../figma/mcp_config.json" }));
    await writeFile(path.join(unsafeName, "plugin.json"), JSON.stringify({ name: "bad-name", mcpServers: "./arbitrary.json" }));
    const blocked = await discoverExternalMcps({ userHome: root, toolId: "antigravity" });
    assert.equal(blocked.issues.length, 2);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("显式 HTTP initialize 分类 OAuth、静态认证与不可达；短超时取消且结果不回显服务正文", async () => {
  const definition: McpServerDefinition = { schemaVersion: 1, id: "remote", title: "Remote", version: "1.0.0", transport: "streamable-http", url: "https://mcp.example/mcp", authMode: "http_header", envSchema: [{ key: "Authorization", label: "Token", required: true, secret: true }] };
  const secret = "secret-never-returned";
  const scenarios = [
    { status: 200, mode: "http_header", challenge: "", expected: "ok" },
    { status: 204, mode: "none", challenge: "", expected: "ok" },
    { status: 401, mode: "oauth_host", challenge: "", expected: "oauth_required" },
    { status: 403, mode: "http_header", challenge: `Bearer realm="${secret}"`, expected: "oauth_required" },
    { status: 401, mode: "http_header", challenge: "Basic", expected: "auth_failed" },
    { status: 503, mode: "none", challenge: "", expected: "unreachable" },
  ] as const;
  for (const scenario of scenarios) {
    const fetcher: typeof fetch = async (_url, init) => {
      assert.equal(init?.method, "POST");
      assert.equal(init?.redirect, "error");
      assert.equal(JSON.parse(String(init?.body)).method, "initialize");
      return new Response(scenario.status === 204 ? null : secret, { status: scenario.status, headers: { "www-authenticate": scenario.challenge } });
    };
    const result = await testMcpConnection({ ...definition, authMode: scenario.mode }, { Authorization: secret }, { fetch: fetcher });
    assert.equal(result.status, scenario.expected);
    assert.ok(!JSON.stringify(result).includes(secret));
    if (result.status === "oauth_required") assert.match(result.message, /端点可达.*OAuth/);
  }
  let aborted = false;
  const timeout = await testMcpConnection({ ...definition, transport: "http" }, { Authorization: secret }, { timeoutMs: 10, fetch: async (_url, init) => new Promise(() => { init?.signal?.addEventListener("abort", () => { aborted = true; }); }) });
  assert.equal(timeout.status, "unreachable"); assert.equal(aborted, true);
  const thrown = await testMcpConnection(definition, { Authorization: secret }, { fetch: async () => { throw new Error(secret); } });
  assert.equal(thrown.status, "unreachable"); assert.ok(!JSON.stringify(thrown).includes(secret));
  const ref = await testMcpConnection({ ...definition, credentialMode: "env_ref" }, { Authorization: "SERVICE_TOKEN" }, { environment: { SERVICE_TOKEN: secret }, fetch: async (_url, init) => { assert.equal(new Headers(init?.headers).get("Authorization"), `Bearer ${secret}`); return new Response(""); } });
  assert.equal(ref.status, "ok");
});

test("stdio 运行时只读检查、未确认拒绝启动、显式握手/超时清理子进程且不回显输出", async () => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), "zhishu-mcp-stdio-")));
  try {
    const marker = path.join(root, "executed");
    const probe = path.join(root, "unknown");
    await writeFile(probe, `#!/bin/sh\ntouch '${marker}'\n`); await chmod(probe, 0o755);
    assert.equal((await checkStdioRuntime(probe)).available, true);
    await assert.rejects(readFile(marker), /ENOENT/);
    assert.equal((await checkStdioRuntime("zhishu-never-exists", { pathValue: "", searchDirs: [] })).available, false);
    const base: McpServerDefinition = { schemaVersion: 1, id: "stdio-test", title: "stdio", version: "1.0.0", transport: "stdio", command: process.execPath, envSchema: [] };
    assert.equal((await testMcpConnection({ ...base, command: path.join(root, "missing") })).status, "runtime_missing");
    assert.equal((await testMcpConnection({ ...FEISHU_MCP_PRESET, command: path.join(root, "missing") })).status, "runtime_missing");
    assert.equal((await testMcpConnection({ ...base, command: probe })).status, "confirmation_required");
    await assert.rejects(readFile(marker), /ENOENT/);
    for (const respond of [true, false]) {
      const pidFile = path.join(root, `pid-${respond}`);
      const script = `const fs = require('node:fs'); fs.writeFileSync(${JSON.stringify(pidFile)}, String(process.pid)); process.on('SIGTERM', () => {}); process.stdin.on('data', () => { ${respond ? "process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:1,result:{private:'never-echo-output'}})+'\\n');" : ""} }); setInterval(() => {}, 1000);`;
      const result = await testMcpConnection({ ...base, args: ["-e", script] }, {}, { allowSpawn: true, timeoutMs: respond ? 3000 : 500 });
      assert.equal(result.status, respond ? "ok" : "unreachable");
      assert.ok(!JSON.stringify(result).includes("never-echo-output"));
      const pid = Number(await readFile(pidFile, "utf8"));
      assert.throws(() => process.kill(pid, 0), /ESRCH/);
    }
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("未知 JSON/TOML、单引号/多行参数与损坏配置的预览均不泄露原始凭据", async () => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), "zhishu-mcp-redaction-")));
  try {
    const secret = "private-raw-value-7281";
    const targets = { antigravity: path.join(root, "ag/mcp.json"), codex: path.join(root, "codex/config.toml") };
    for (const target of Object.values(targets)) await mkdir(path.dirname(target), { recursive: true });
    await writeFile(targets.antigravity, JSON.stringify({ unrelated: { misc: secret }, mcpServers: { external: { command: "node", args: [secret], env: { NOT_SENSITIVE_NAME: secret }, headers: { Foo: secret } } } }));
    await writeFile(targets.codex, `[mcp_servers.external]\nargs = [\n '${secret}',\n]\n[mcp_servers.external.env]\nNOT_SENSITIVE_NAME = '${secret}' # ${secret}\n`);
    const engine = new McpConfigEngine(path.join(root, "receipts"), targets);
    const definition: McpServerDefinition = { schemaVersion: 1, id: "safe", title: "Safe", version: "1.0.0", transport: "stdio", command: "node", args: ["--token", secret], envSchema: [] };
    for (const tool of ["antigravity", "codex"] as const) {
      const preview = await engine.preview("install", tool, definition);
      assert.ok(!JSON.stringify(preview).includes(secret));
      await engine.apply(preview.token);
      assert.ok(!(await readFile(path.join(root, `receipts/${tool}--safe.json`), "utf8")).includes(secret));
    }
    await writeFile(targets.antigravity, `{ "env": "${secret}" broken`);
    const broken = await engine.preview("uninstall", "antigravity", definition);
    assert.ok(broken.conflicts.length); assert.ok(!JSON.stringify(broken).includes(secret));
    await assert.rejects(engine.apply(broken.token), /冲突/);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test("McpConfigEngine 在 Antigravity JSON 与 Codex TOML 中完成脱敏预览、保留用户配置、漂移阻断与卸载", async () => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), "zhishu-mcp-core-")));
  try {
    const agyConfig = path.join(root, ".gemini", "config", "mcp_config.json");
    const codexConfig = path.join(root, ".codex", "config.toml");
    await mkdir(path.dirname(agyConfig), { recursive: true });
    await mkdir(path.dirname(codexConfig), { recursive: true });
    await writeFile(agyConfig, JSON.stringify({ mcpServers: { existing: { command: "echo" } } }, null, 2));
    await writeFile(codexConfig, 'model = "gpt-5"\n');

    const engine = new McpConfigEngine(path.join(root, "receipts"), {
      antigravity: agyConfig,
      codex: codexConfig,
    });
    const secret = "cli_secret_value_3f9a";

    for (const toolId of ["antigravity", "codex"] as const) {
      const preview = await engine.preview("install", toolId, FEISHU_MCP_PRESET, {
        FEISHU_APP_ID: "cli_123456",
        FEISHU_APP_SECRET: secret,
      });
      assert.deepEqual(preview.conflicts, []);
      assert.ok(!preview.maskedAfter.includes(secret), `${toolId} 预览严禁泄露明文密钥`);
      assert.match(preview.maskedAfter, /••••3f9a/);

      const receipt = await engine.apply(preview.token);
      assert.equal(receipt?.id, "feishu-mcp");
      const receiptText = await readFile(path.join(root, "receipts", `${toolId}--feishu-mcp.json`), "utf8");
      assert.ok(!receiptText.includes(secret), "安装回执严禁持久化明文密钥");

      const written = await readFile(toolId === "antigravity" ? agyConfig : codexConfig, "utf8");
      assert.ok(written.includes(secret));
      if (toolId === "antigravity") {
        assert.match(written, /"existing"/);
      } else {
        assert.match(written, /model = "gpt-5"/);
      }

      // 人为篡改配置触发漂移阻断
      await writeFile(toolId === "antigravity" ? agyConfig : codexConfig, `${written}\n`);
      if (toolId === "codex") {
        const drifted = written.replace("cli_123456", "cli_tampered");
        await writeFile(codexConfig, drifted);
        const driftPreview = await engine.preview("uninstall", "codex", FEISHU_MCP_PRESET);
        assert.match(driftPreview.conflicts.join(" "), /漂移/);
        await assert.rejects(engine.apply(driftPreview.token), /冲突/);
        await writeFile(codexConfig, written);
      }

      const uninstallPreview = await engine.preview("uninstall", toolId, FEISHU_MCP_PRESET);
      assert.deepEqual(uninstallPreview.conflicts, []);
      await engine.apply(uninstallPreview.token);
      const afterUninstall = await readFile(toolId === "antigravity" ? agyConfig : codexConfig, "utf8");
      assert.ok(!afterUninstall.includes("feishu-mcp"));
      if (toolId === "antigravity") assert.match(afterUninstall, /"existing"/);
      else assert.match(afterUninstall, /model = "gpt-5"/);
    }
    assert.deepEqual(await engine.list(), []);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("McpConfigEngine 拒绝覆盖未知同名配置与符号链接路径", async () => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), "zhishu-mcp-guard-")));
  try {
    const agyConfig = path.join(root, ".gemini", "config", "mcp_config.json");
    const codexConfig = path.join(root, ".codex", "config.toml");
    await mkdir(path.dirname(agyConfig), { recursive: true });
    await mkdir(path.dirname(codexConfig), { recursive: true });
    await writeFile(agyConfig, JSON.stringify({ mcpServers: { "feishu-mcp": { command: "custom" } } }));
    await writeFile(codexConfig, '[mcp_servers.feishu-mcp]\ncommand = "custom"\n');

    const engine = new McpConfigEngine(path.join(root, "receipts"), {
      antigravity: agyConfig,
      codex: codexConfig,
    });
    const agyCollision = await engine.preview("install", "antigravity", FEISHU_MCP_PRESET, {
      FEISHU_APP_ID: "cli_1",
      FEISHU_APP_SECRET: "secret_1234",
    });
    assert.match(agyCollision.conflicts.join(" "), /未知 MCP/);
    const codexCollision = await engine.preview("install", "codex", FEISHU_MCP_PRESET, {
      FEISHU_APP_ID: "cli_1",
      FEISHU_APP_SECRET: "secret_1234",
    });
    assert.match(codexCollision.conflicts.join(" "), /未知 MCP/);

    if (process.platform !== "win32") {
      const outside = path.join(root, "outside.json");
      await writeFile(outside, "{}");
      const linked = path.join(root, "linked.json");
      await symlink(outside, linked);
      const linkEngine = new McpConfigEngine(path.join(root, "receipts2"), {
        antigravity: linked,
        codex: codexConfig,
      });
      await assert.rejects(
        linkEngine.preview("install", "antigravity", FEISHU_MCP_PRESET, {
          FEISHU_APP_ID: "cli_1",
          FEISHU_APP_SECRET: "secret_1234",
        }),
        /普通文件/,
      );
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("McpConfigEngine：JSON 键序规范化、HTTP 连字符 Header、自定义 secret 脱敏与冲突覆盖修复", async () => {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), "zhishu-mcp-p0-")));
  try {
    const agyConfig = path.join(root, ".gemini", "config", "mcp_config.json");
    const codexConfig = path.join(root, ".codex", "config.toml");
    await mkdir(path.dirname(agyConfig), { recursive: true });
    await mkdir(path.dirname(codexConfig), { recursive: true });
    await writeFile(codexConfig, '[mcp_servers."quoted-svc"]\nurl = "https://other.example"\n');

    const httpDef = {
      schemaVersion: 1 as const,
      id: "corp-http-mcp",
      title: "企业 HTTP MCP",
      version: "1.0.0",
      transport: "http" as const,
      url: "https://mcp.corp.example/sse",
      envSchema: [{ key: "X-API-Key", label: "API Key", required: true, secret: true }],
    };

    const engine = new McpConfigEngine(path.join(root, "receipts"), {
      antigravity: agyConfig,
      codex: codexConfig,
    });

    // 1. 支持 HTTP 带连字符 Header，并对 Antigravity / Codex 均严格脱敏
    const secret = "xkey_super_secret_8842";
    const agyInstall = await engine.preview("install", "antigravity", httpDef, { "X-API-Key": secret });
    assert.deepEqual(agyInstall.conflicts, []);
    assert.ok(!agyInstall.maskedAfter.includes(secret));
    await engine.apply(agyInstall.token);

    // 2. 重排 JSON 键序后仍应判定为无漂移
    const rawJson = JSON.parse(await readFile(agyConfig, "utf8"));
    const entry = rawJson.mcpServers["corp-http-mcp"];
    rawJson.mcpServers["corp-http-mcp"] = { headers: entry.headers, serverUrl: entry.serverUrl };
    await writeFile(agyConfig, JSON.stringify(rawJson, null, 2));
    assert.deepEqual((await engine.list())[0]?.issues, []);

    // 3. Codex 安装后再次预览时 maskedBefore 绝不泄露自定义 secret 字段
    const codexInstall = await engine.preview("install", "codex", httpDef, { "X-API-Key": secret });
    assert.deepEqual(codexInstall.conflicts, []);
    await engine.apply(codexInstall.token);
    const codexUpdate = await engine.preview(
      "update",
      "codex",
      httpDef,
      { "X-API-Key": "xkey_next_secret_9911" },
      { allSchemas: new Map([[httpDef.id, httpDef.envSchema]]) },
    );
    assert.ok(!codexUpdate.maskedBefore.includes(secret));
    assert.ok(!codexUpdate.maskedAfter.includes("xkey_next_secret_9911"));

    // 4. 配置文件损坏时 preview 不崩溃且允许 allowConflictOverride 覆盖修复或 forgetReceipt
    await writeFile(agyConfig, "{broken json");
    const brokenPreview = await engine.preview("uninstall", "antigravity", httpDef);
    assert.ok(brokenPreview.conflicts.length > 0);
    await engine.forgetReceipt("antigravity", httpDef.id);
    assert.equal((await engine.list()).filter((r) => r.toolId === "antigravity").length, 0);

    // 5. Codex 漂移后通过 allowConflictOverride 强制覆盖修复
    await writeFile(codexConfig, `${await readFile(codexConfig, "utf8")}\n# drift\n`);
    const forceFix = await engine.preview(
      "update",
      "codex",
      httpDef,
      { "X-API-Key": "xkey_repaired_7711" },
      { allowConflictOverride: true, allSchemas: new Map([[httpDef.id, httpDef.envSchema]]) },
    );
    assert.deepEqual(forceFix.conflicts, []);
    await engine.apply(forceFix.token);
    assert.deepEqual((await engine.list())[0]?.issues, []);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
