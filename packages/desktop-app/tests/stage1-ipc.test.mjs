import assert from "node:assert/strict";
import { build } from "esbuild";
import { EventEmitter } from "node:events";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import test from "node:test";

const require = createRequire(import.meta.url);
const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function compile(filename, suffix = "") {
  const source = await readFile(path.join(appDir, "electron", filename), "utf8");
  const result = await build({ stdin: { contents: source + suffix, resolveDir: path.join(appDir, "electron"), loader: "ts" }, bundle: true, write: false, platform: "node", format: "cjs", target: "node22", external: ["electron", "electron-updater", "yaml", "tar"], loader: { ".md": "text", ".svg": "text", ".yaml": "text" }, logLevel: "silent" });
  return result.outputFiles[0].text;
}

function evaluate(code, electron) {
  const module = { exports: {} };
  vm.runInNewContext("(function(require,module,exports,__dirname){" + code + "\n})", { process, Buffer, URL, fetch, Headers, Request, Response, AbortController, AbortSignal, TextDecoder, TextEncoder, console, setTimeout, clearTimeout, setInterval, clearInterval }, { filename: "stage1-ipc.cjs" })((name) => {
    if (name === "electron") return electron;
    if (name === "electron-updater") return { autoUpdater: { on() {} }, CancellationToken: class {} };
    return require(name);
  }, module, module.exports, path.join(appDir, "build"));
  return module.exports;
}

test("Preload 只暴露具名方法，九个新增 IPC 契约及参数逐一对应", async () => {
  const calls = []; let api;
  evaluate(await compile("preload.ts"), { contextBridge: { exposeInMainWorld(name, value) { assert.equal(name, "zhishu"); api = value; } }, ipcRenderer: { invoke: async (channel, ...args) => { calls.push({ channel, args }); } } });
  const definition = { transport: "streamable-http" };
  await api.discoverExternalMcps({ toolId: "codex" });
  await api.checkStdioRuntime("npx");
  await api.testMcpConnection(definition, {}, { allowSpawn: false });
  await api.planBatchPluginUpdate({ toolId: "antigravity" });
  await api.applyBatchPluginUpdate([{ pluginId: "plugin-test", toolId: "codex" }]);
  await api.listDocs(); await api.readDoc("01-test"); await api.searchDocs("OAuth"); await api.openDocsWindow("01-test");
  assert.deepEqual(calls.map((item) => item.channel), ["mcp:discover-external", "mcp:check-runtime", "mcp:test-connection", "assets:plan-batch-update", "assets:apply-batch-update", "docs:list", "docs:read", "docs:search", "docs:open-window"]);
  assert.equal(calls[2].args[0], definition); assert.equal(calls[2].args[2].allowSpawn, false);
  assert.equal(api.ipcRenderer, undefined); assert.equal(api.send, undefined);
});

test("主进程校验发送方/子帧/参数；文档副窗复用并聚焦且只拥有文档 IPC", async () => {
  const handlers = new Map(); const created = [];
  class FakeWindow extends EventEmitter {
    constructor(options = {}) {
      super(); this.options = options; this.loads = []; this.webContents = new EventEmitter();
      this.webContents.mainFrame = {}; this.webContents.setWindowOpenHandler = (handler) => { this.windowOpen = handler; };
      this.webContents.send = () => {}; created.push(this);
    }
    isDestroyed() { return false; } isMinimized() { return false; }
    show() { this.shown = true; } focus() { this.focused = true; }
    async loadFile(file, options) { this.loads.push({ file, options }); }
  }
  const electron = { app: { isPackaged: true, setName() {}, getVersion: () => "2.3.3", requestSingleInstanceLock: () => false, quit() {} }, BrowserWindow: FakeWindow, ipcMain: { handle: (name, handler) => handlers.set(name, handler) } };
  const exports = evaluate(await compile("main.ts", "\nexport function bindIpcFixture(services, main) { assetOperations=services.assets; mcpOperations=services.mcp; docsService=services.docs; window=main; registerHandlers(); }\n"), electron);
  const calls = [];
  const services = {
    assets: { planBatchPluginUpdate: async (options) => { calls.push(options); return { candidates: [], skippedDrifted: [] }; }, applyBatchPluginUpdate: async (items) => items },
    mcp: { discoverExternalMcps: async (options) => options, checkStdioRuntime: async (command) => ({ available: command === "node" }), testMcpConnection: async (_definition, _env, options) => ({ status: options?.allowSpawn ? "ok" : "confirmation_required" }) },
    docs: { list: async () => ({ documents: [] }), read: async (slug) => { if (slug !== "01-test") throw new Error("unknown slug"); return { slug }; }, search: async (query) => [query] },
  };
  const main = new FakeWindow(); exports.bindIpcFixture(services, main);
  const definition = { schemaVersion: 1, id: "test", title: "Test", version: "1.0.0", transport: "streamable-http", url: "https://mcp.example/mcp", authMode: "none", envSchema: [] };
  const invoke = (channel, sender = main, args = [], frame = sender.webContents.mainFrame) => handlers.get(channel)({ sender: sender.webContents, senderFrame: frame }, ...args);
  await assert.rejects(invoke("docs:list", new FakeWindow()), /来源/);
  await assert.rejects(invoke("docs:list", main, [], {}), /来源/);
  await assert.rejects(invoke("assets:plan-batch-update", main, [{ toolId: "unknown" }]), /参数/);
  await assert.rejects(invoke("assets:apply-batch-update", main, [[]]), /无效/);
  await assert.rejects(invoke("mcp:discover-external", main, [{ userHome: "/secret" }]), /参数/);
  await assert.rejects(invoke("mcp:test-connection", main, [definition, {}, { allowSpawn: "yes" }]), /参数/);
  await assert.rejects(invoke("mcp:test-connection", main, [definition, {}, { environment: { SECRET: "private" } }]), /参数/);
  await assert.rejects(invoke("docs:open-window", main, ["../secret"]), /unknown slug/);
  await invoke("assets:plan-batch-update", main, [{ toolId: "codex" }]);
  assert.equal(calls[0].toolId, "codex");
  await invoke("docs:open-window", main, ["01-test"]);
  const docs = created.at(-1);
  assert.equal(docs.options.webPreferences.sandbox, true);
  assert.equal(docs.options.webPreferences.nodeIntegration, false);
  assert.equal(docs.options.webPreferences.contextIsolation, true);
  assert.match(docs.options.webPreferences.preload, /preload\.cjs$/);
  assert.equal(docs.loads[0].options.query.view, "docs"); assert.equal(docs.loads[0].options.query.slug, "01-test");
  assert.equal(docs.windowOpen().action, "deny");
  const before = created.length;
  await invoke("docs:open-window", main, ["01-test"]);
  assert.equal(created.length, before); assert.equal(docs.focused, true);
  assert.equal((await invoke("docs:read", docs, ["01-test"])).slug, "01-test");
  await assert.rejects(invoke("assets:apply-batch-update", docs, [[{ pluginId: "plugin-test", toolId: "codex" }]]), /来源/);
});
