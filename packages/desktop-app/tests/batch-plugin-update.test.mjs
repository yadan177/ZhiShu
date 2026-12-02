import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import test from "node:test";
const require = createRequire(import.meta.url);
const { PluginLibrary } = require("../build/plugin-library.cjs");
const { AssetOperations } = require("../build/asset-operations.cjs");

async function fixture() {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), "zhishu-batch-")));
  const home = path.join(root, "home"); await mkdir(home);
  const officialDir = path.join(root, "official-v1");
  const library = new PluginLibrary(path.join(root, "imports"), [officialDir]);
  const hosts = new Map();
  const control = { failNextUpdate: false, updates: [], validations: 0 };
  const host = {
    inspect: async (name) => ({ installed: hosts.has(name), enabled: hosts.has(name), cached: hosts.has(name) }),
    validate: async (name) => { control.validations++; return hosts.has(name) ? [] : ["宿主插件缺失"]; },
    install: async (name, destination, files) => {
      const manifest = JSON.parse((files.get(".codex-plugin/plugin.json") ?? files.get("plugin.json")).toString());
      if (manifest.version === "2.0.0") {
        control.updates.push(name);
        if (control.failNextUpdate) { control.failNextUpdate = false; throw Object.assign(new Error("fixture permission failure"), { code: "EACCES" }); }
      }
      hosts.set(name, destination);
      return { pluginId: name, cachePath: destination, files: {} };
    },
    remove: async (name) => { hosts.delete(name); },
  };
  const operations = new AssetOperations(library, path.join(root, "state"), { userHome: home, codexHome: path.join(home, ".codex"), host, findCli: async () => undefined });
  const plugin = async (version, name = "zhishu-product-pm", official = true, extra = "") => {
    const directory = path.join(root, `${official ? "official" : "private"}-v${version}`, name);
    await mkdir(path.join(directory, "skills/sample"), { recursive: true });
    await writeFile(path.join(directory, "plugin.json"), JSON.stringify({ name, version, author: { name: official ? "智枢官方" : "Private" }, description: "Batch fixture" }));
    await writeFile(path.join(directory, "skills/sample/SKILL.md"), `---\nname: sample\ndescription: Batch fixture\n---\nVersion ${version} ${extra}\n`);
    const inspected = await library.inspect(directory);
    if (official) {
      if (version !== "1.0.0") library.addOfficialDirectory(path.dirname(directory), { [name]: inspected.sourceDigest });
      return inspected;
    }
    return library.import(directory, inspected.sourceDigest);
  };
  // 构造器指定的内置目录是官方来源的信任边界。
  await mkdir(officialDir, { recursive: true });
  const first = await plugin("1.0.0");
  // 将测试生成的首版目录注册为已验证官方快照。
  library.addOfficialDirectory(path.join(root, "official-v1.0.0"), { [first.name]: first.sourceDigest });
  const install = async (source, toolId) => operations.apply((await operations.preview("install", source.key, toolId)).token);
  return { root, home, operations, library, plugin, first, install, control };
}

test("批量审查按插件聚合多终端、保持单终端范围，排除私有 Skill/私有插件且拒绝未经审查执行", async () => {
  const f = await fixture();
  try {
    for (const tool of ["codex", "antigravity"]) await f.install(f.first, tool);
    const privatePlugin = await f.plugin("1.0.0", "zhishu-ui-design", false);
    await f.install(privatePlugin, "antigravity");
    await f.plugin("2.0.0", "zhishu-ui-design");
    const skillDir = path.join(f.root, "private-skill"); await mkdir(skillDir);
    await writeFile(path.join(skillDir, "SKILL.md"), "---\nname: private-skill\ndescription: Private skill\n---\nPrivate\n");
    const inspected = await f.library.inspect(skillDir); const skill = await f.library.import(skillDir, inspected.sourceDigest);
    await f.install(skill, "antigravity");
    await f.plugin("2.0.0");
    const noReview = await f.operations.applyBatchPluginUpdate([{ pluginId: "plugin-zhishu-product-pm", toolId: "codex" }]);
    assert.equal(noReview.failed[0].code, "PLAN_EXPIRED");
    const all = await f.operations.planBatchPluginUpdate();
    assert.equal(all.candidates.length, 1);
    assert.equal(all.candidates[0].targets.length, 2);
    assert.ok(all.candidates[0].summary.modified > 0);
    assert.ok(all.candidates[0].targets.every((target) => target.planToken && target.changes.length));
    f.control.validations = 0;
    await f.operations.planBatchPluginUpdate({ toolId: "antigravity" });
    assert.equal(f.control.validations, 0, "单选 Antigravity 不应读取或验证 Codex 终端");
    const scoped = await f.operations.planBatchPluginUpdate({ toolId: "codex" });
    assert.deepEqual(scoped.candidates[0].targets.map((item) => item.toolId), ["codex"]);
    const outsideScope = await f.operations.applyBatchPluginUpdate([{ pluginId: "plugin-zhishu-product-pm", toolId: "antigravity" }]);
    assert.equal(outsideScope.failed[0].code, "PLAN_EXPIRED");
    const applied = await f.operations.applyBatchPluginUpdate([{ pluginId: "plugin-zhishu-product-pm", toolId: "codex" }]);
    assert.equal(applied.succeeded.length, 1); assert.deepEqual(applied.failed, []);
    const installed = await f.operations.list();
    assert.equal(installed.find((item) => item.id === "plugin-zhishu-product-pm" && item.target.ideId === "antigravity").version, "1.0.0");
    assert.equal(installed.find((item) => item.id === "plugin-zhishu-ui-design").version, "1.0.0");
    await assert.rejects(f.operations.applyBatchPluginUpdate([]), /有效/);
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test("漂移项自动排除；审阅后并发改变被写入前哈希拦截，其余终端正常提交", async () => {
  const f = await fixture();
  try {
    for (const tool of ["codex", "antigravity"]) await f.install(f.first, tool);
    await f.plugin("2.0.0");
    const file = path.join(f.home, ".gemini/config/plugins/zhishu-product-pm/skills/sample/SKILL.md");
    const original = await readFile(file);
    await writeFile(file, "local manual change");
    const drift = await f.operations.planBatchPluginUpdate();
    assert.deepEqual(drift.candidates[0].targets.map((item) => item.toolId), ["codex"]);
    assert.equal(drift.skippedDrifted.length, 1);
    assert.equal(drift.skippedDrifted[0].toolId, "antigravity");
    await writeFile(file, original);
    const reviewed = await f.operations.planBatchPluginUpdate();
    assert.equal(reviewed.candidates[0].targets.length, 2);
    await writeFile(file, "concurrent edit after review");
    const result = await f.operations.applyBatchPluginUpdate(reviewed.candidates.flatMap((item) => item.targets.map((target) => ({ pluginId: item.pluginId, toolId: target.toolId }))));
    assert.equal(result.succeeded.length, 1); assert.equal(result.skippedDrifted.length, 1);
    assert.equal(await readFile(file, "utf8"), "concurrent edit after review");
    assert.equal((await f.operations.list()).find((item) => item.target.ideId === "codex").version, "2.0.0");
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test("单目标写入失败独立回滚，保留已成功目标，修复后用同一接口仅重试失败项", async () => {
  const f = await fixture();
  try {
    for (const tool of ["codex", "antigravity"]) await f.install(f.first, tool);
    await f.plugin("2.0.0");
    const plan = await f.operations.planBatchPluginUpdate();
    f.control.failNextUpdate = true;
    const items = plan.candidates.flatMap((item) => item.targets.map((target) => ({ pluginId: item.pluginId, toolId: target.toolId })));
    const first = await f.operations.applyBatchPluginUpdate(items);
    assert.equal(first.succeeded.length, 1); assert.equal(first.failed.length, 1); assert.deepEqual(first.skippedDrifted, []);
    assert.equal(first.failed[0].code, "EACCES");
    let installed = await f.operations.list();
    assert.equal(installed.find((item) => item.target.ideId === "codex").version, "1.0.0");
    assert.equal(installed.find((item) => item.target.ideId === "antigravity").version, "2.0.0");
    const retry = await f.operations.applyBatchPluginUpdate(first.failed.map(({ pluginId, toolId }) => ({ pluginId, toolId })));
    assert.equal(retry.succeeded.length, 1); assert.deepEqual(retry.failed, []);
    installed = await f.operations.list();
    assert.ok(installed.every((item) => item.version === "2.0.0" && !item.issues.length));
    assert.equal((await f.operations.planBatchPluginUpdate()).candidates.length, 0);
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test("写锁阻断可重试；未知文件冲突自动跳过，不进入覆盖修复路径", async () => {
  const f = await fixture();
  try {
    await f.install(f.first, "antigravity");
    await f.plugin("2.0.0");
    const item = { pluginId: "plugin-zhishu-product-pm", toolId: "antigravity" };
    await f.operations.planBatchPluginUpdate();
    const lock = path.join(f.root, "state/receipts/.operation-lock");
    await mkdir(lock); await writeFile(path.join(lock, "lock.json"), JSON.stringify({ pid: process.pid }));
    const blocked = await f.operations.applyBatchPluginUpdate([item]);
    assert.equal(blocked.failed.length, 1); assert.equal(blocked.succeeded.length, 0);
    await rm(lock, { recursive: true });
    assert.equal((await f.operations.applyBatchPluginUpdate([item])).succeeded.length, 1);
    const next = await f.plugin("3.0.0");
    await writeFile(path.join(next.sourceRoot, "new.txt"), "official content");
    const modified = await f.library.inspect(next.sourceRoot);
    f.library.addOfficialDirectory(path.dirname(next.sourceRoot), { [modified.name]: modified.sourceDigest });
    const userFile = path.join(f.home, ".gemini/config/plugins/zhishu-product-pm/new.txt");
    await writeFile(userFile, "unknown user content");
    const conflict = await f.operations.planBatchPluginUpdate();
    assert.deepEqual(conflict.candidates, []); assert.equal(conflict.skippedDrifted.length, 1);
    assert.equal(await readFile(userFile, "utf8"), "unknown user content");
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test("单条损坏回执隔离为跳过项，不阻断另一个健康终端的审查与执行", async () => {
  const f = await fixture();
  try {
    for (const tool of ["codex", "antigravity"]) await f.install(f.first, tool);
    await f.plugin("2.0.0");
    await writeFile(path.join(f.root, "state/receipts/antigravity--plugin-zhishu-product-pm.json"), "broken private-receipt-value");
    const plan = await f.operations.planBatchPluginUpdate();
    assert.equal(plan.skippedDrifted.length, 1); assert.equal(plan.skippedDrifted[0].toolId, "antigravity");
    assert.ok(!JSON.stringify(plan).includes("private-receipt-value"));
    assert.deepEqual(plan.candidates[0].targets.map((item) => item.toolId), ["codex"]);
    const applied = await f.operations.applyBatchPluginUpdate([{ pluginId: "plugin-zhishu-product-pm", toolId: "codex" }]);
    assert.equal(applied.succeeded.length, 1);
  } finally { await rm(f.root, { recursive: true, force: true }); }
});
