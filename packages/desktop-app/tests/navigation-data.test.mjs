import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const { NavigationDataStore, getNavigationData } = require("../build/navigation-data.cjs");

function deferred() {
  const { promise, resolve, reject } = Promise.withResolvers();
  return { promise, resolve, reject };
}

function snapshot(tools = []) {
  return { tools, assets: [], mcps: [], legacyAssets: [], legacyMcps: [] };
}

function fixture(overrides = {}) {
  const calls = { sources: 0, catalog: 0, snapshot: 0 };
  const api = {
    listPluginImports: async () => { calls.sources++; return [{ key: "local" }]; },
    listMcpCatalog: async () => { calls.catalog++; return []; },
    getToolsSnapshot: async () => { calls.snapshot++; return snapshot([{ id: "codex" }]); },
    ...overrides,
  };
  return { api, calls };
}

test("本地目录先显示，不等待远程更新或较慢的工具盘点", async () => {
  const remote = deferred(), tools = deferred(), catalogShown = deferred();
  const { api } = fixture({ checkPluginUpdates: () => remote.promise, getToolsSnapshot: () => tools.promise });
  const store = new NavigationDataStore(api);
  const unsubscribe = store.subscribe(() => { if (store.getSnapshot().sources) catalogShown.resolve(); });
  const updates = store.checkUpdates();
  const local = store.refresh();
  await catalogShown.promise;
  assert.deepEqual(store.getSnapshot().sources, [{ key: "local" }]);
  assert.equal(store.getSnapshot().snapshot, undefined);
  assert.equal(store.getSnapshot().pending.snapshot, true);
  tools.resolve(snapshot());
  await local;
  assert.deepEqual(store.getSnapshot().snapshot, snapshot());
  remote.resolve({ version: "2.2.0" });
  await updates;
  unsubscribe();
});

test("两个页面复用同一 API 的缓存与进行中的读取，其他 API 隔离", async () => {
  const read = deferred();
  let count = 0;
  const { api } = fixture({ listPluginImports: () => { count++; return read.promise; } });
  const store = getNavigationData(api);
  assert.equal(store, getNavigationData(api));
  assert.notEqual(store, getNavigationData(fixture().api));
  const first = store.refresh(), second = store.refresh();
  read.resolve([{ key: "cached" }]);
  await Promise.all([first, second]);
  await store.refresh();
  assert.equal(count, 1);
  assert.deepEqual(store.getSnapshot().sources, [{ key: "cached" }]);
});

test("十秒缓存到期或写入后的强制刷新会重新读取，等待中仍保留已有数据", async () => {
  let now = 0;
  const { api, calls } = fixture();
  const store = new NavigationDataStore(api, () => now);
  await store.refresh();
  now = 9999;
  await store.refresh();
  assert.deepEqual(calls, { sources: 1, catalog: 1, snapshot: 1 });
  now = 10_000;
  const pending = store.refresh();
  assert.deepEqual(store.getSnapshot().sources, [{ key: "local" }]);
  await pending;
  assert.deepEqual(calls, { sources: 2, catalog: 2, snapshot: 2 });
  await store.refresh(true);
  assert.deepEqual(calls, { sources: 3, catalog: 3, snapshot: 3 });
});

test("较早的异步结果不能覆盖写入后刷新的最新数据", async () => {
  const old = deferred();
  let count = 0;
  const { api } = fixture({ listPluginImports: () => ++count === 1 ? old.promise : Promise.resolve([{ key: "new" }]) });
  const store = new NavigationDataStore(api);
  const first = store.refresh();
  await Promise.resolve();
  await store.refresh(true);
  old.resolve([{ key: "old" }]);
  await first;
  assert.deepEqual(store.getSnapshot().sources, [{ key: "new" }]);
  assert.equal(store.getSnapshot().pending.sources, false);
});

test("读取失败保留本地数据并允许下次重试，不阻断其他区块", async () => {
  let fail = false;
  const { api } = fixture({ listPluginImports: async () => { if (fail) throw new Error("目录读取失败"); return [{ key: "local" }]; } });
  const store = new NavigationDataStore(api);
  await store.refresh();
  fail = true;
  await store.refresh(true);
  assert.deepEqual(store.getSnapshot().sources, [{ key: "local" }]);
  assert.equal(store.getSnapshot().errors.sources, "目录读取失败");
  assert.ok(store.getSnapshot().snapshot);
  fail = false;
  await store.refresh();
  assert.equal(store.getSnapshot().errors.sources, undefined);
});

test("后台更新按发布检查结果刷新目录，重复检查合并且不重扫工具", async () => {
  const remote = deferred();
  let updateCalls = 0;
  const { api, calls } = fixture({ checkPluginUpdates: async () => { updateCalls++; return remote.promise; } });
  const store = new NavigationDataStore(api);
  await store.refresh();
  const first = store.checkUpdates(), second = store.checkUpdates();
  assert.equal(first, second);
  remote.resolve({ version: "2.2.0", checkedAt: "2026-11-30T01:00:00Z" });
  await first;
  assert.equal(updateCalls, 1);
  assert.deepEqual(calls, { sources: 2, catalog: 1, snapshot: 1 });
  await store.checkUpdates();
  assert.deepEqual(calls, { sources: 2, catalog: 1, snapshot: 1 });
  await store.checkUpdates(true);
  assert.equal(calls.sources, 3);
});

test("远程更新离线或抛出异常时仍保留本地目录，可重试", async () => {
  let mode = "offline";
  const { api } = fixture({ checkPluginUpdates: async () => {
    if (mode === "throw") throw new Error("网络异常");
    return mode === "offline" ? { error: "当前离线" } : { version: "2.2.0" };
  } });
  const store = new NavigationDataStore(api);
  await Promise.all([store.refresh(), store.checkUpdates()]);
  assert.equal(store.getSnapshot().errors.updates, "当前离线");
  assert.deepEqual(store.getSnapshot().sources, [{ key: "local" }]);
  mode = "throw";
  await store.checkUpdates(true);
  assert.equal(store.getSnapshot().errors.updates, "网络异常");
  mode = "success";
  await store.checkUpdates(true);
  assert.equal(store.getSnapshot().errors.updates, undefined);
});

test("旧版桥接独立读取保留成功区块并报告部分失败", async () => {
  const { api } = fixture({
    getToolsSnapshot: undefined,
    inspectTools: async () => [{ id: "codex" }],
    listUserAssets: async () => { throw new Error("安装回执读取失败"); },
    listInstalledMcps: async () => [{ id: "local-mcp" }],
  });
  const store = new NavigationDataStore(api);
  await store.refresh();
  assert.equal(store.getSnapshot().snapshot.tools[0].id, "codex");
  assert.equal(store.getSnapshot().snapshot.mcps[0].id, "local-mcp");
  assert.deepEqual(store.getSnapshot().snapshot.assets, []);
  assert.match(store.getSnapshot().errors.snapshot, /安装回执读取失败/);
});

test("页面卸载后不再收到通知，共享读取仍可为下一页完成", async () => {
  const read = deferred();
  const { api } = fixture({ listPluginImports: () => read.promise });
  const store = new NavigationDataStore(api);
  let notifications = 0;
  const unsubscribe = store.subscribe(() => { notifications++; });
  const pending = store.refresh();
  unsubscribe();
  const before = notifications;
  read.resolve([{ key: "finished-after-unmount" }]);
  await pending;
  assert.equal(notifications, before);
  assert.equal(store.getSnapshot().sources[0].key, "finished-after-unmount");
});
