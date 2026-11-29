import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { cp, mkdtemp, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { c } from "tar";
import test from "node:test";

const require = createRequire(import.meta.url);
const { PluginLibrary, PRESET_ORDER } = require("../build/plugin-library.cjs");
const { PluginUpdates } = require("../build/plugin-updates.cjs");
const { AssetOperations } = require("../build/asset-operations.cjs");
const repo = fileURLToPath(new URL("../../../", import.meta.url));
const sourceCommit = "b".repeat(40);
const updatedGuidance = "更新验收：核对界面编号与来源。";
async function fixture(t) {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), "zhishu-plugin-update-")));
  t.after(() => rm(root, { recursive: true, force: true }));
  const builtin = path.join(root, "builtin");
  await cp(path.join(repo, "plugins"), builtin, { recursive: true });
  for (const name of PRESET_ORDER) {
    const file = path.join(builtin, name, "plugin.json");
    const manifest = JSON.parse(await readFile(file, "utf8"));
    manifest.version = "2.1.0";
    await writeFile(file, JSON.stringify(manifest));
  }
  const skill = "zhishu-ui-design/skills/ui-handoff-checklist/SKILL.md";
  const library = new PluginLibrary(path.join(root, "imports"), [builtin]);
  const archives = new Map();
  async function release(version) {
    if (archives.has(version)) return archives.get(version);
    const stage = path.join(root, `release-${version}`);
    await mkdir(stage);
    await cp(path.join(repo, "plugins"), path.join(stage, "plugins"), { recursive: true });
    for (const name of PRESET_ORDER) {
      const file = path.join(stage, "plugins", name, "plugin.json");
      const manifest = JSON.parse(await readFile(file, "utf8"));
      manifest.version = version;
      await writeFile(file, JSON.stringify(manifest));
    }
    const updatedSkill = path.join(stage, "plugins", skill);
    await writeFile(updatedSkill, `${await readFile(updatedSkill, "utf8")}\n${updatedGuidance}\n`);
    await cp(path.join(repo, "LICENSE"), path.join(stage, "LICENSE"));
    await writeFile(path.join(stage, "zhishu-release.json"), JSON.stringify({ schemaVersion: 1, version, sourceCommit }));
    const archive = path.join(root, `${version}.tgz`);
    await c({ gzip: true, file: archive, cwd: stage }, ["LICENSE", "zhishu-release.json", "plugins"]);
    const bytes = await readFile(archive);
    const value = { bytes, digest: `sha256:${createHash("sha256").update(bytes).digest("hex")}` };
    archives.set(version, value);
    return value;
  }
  let version = "2.1.1", offline = false, badDigest = false, missing = false;
  let downloads = 0, requests = 0;
  const fetcher = async (url) => {
    requests++;
    if (offline) throw new Error("离线");
    const data = await release(version);
    if (url === "https://api.github.com/repos/yadan177/ZhiShu/releases/latest") return Response.json({
      tag_name: `v${version}`, draft: false, prerelease: false,
      assets: missing ? [] : [{ name: "zhishu-plugins.tar.gz", digest: badDigest ? `sha256:${"0".repeat(64)}` : data.digest,
        size: data.bytes.length, browser_download_url: `https://github.com/yadan177/ZhiShu/releases/download/v${version}/zhishu-plugins.tar.gz` }],
    });
    assert.equal(url, `https://github.com/yadan177/ZhiShu/releases/download/v${version}/zhishu-plugins.tar.gz`);
    downloads++;
    return new Response(data.bytes);
  };
  const directory = path.join(root, "official");
  const updater = new PluginUpdates(directory, library, fetcher);
  return { root, library, updater, directory, builtin, fetcher, skill, release,
    set(options) { ({ version = version, offline = offline, badDigest = badDigest, missing = missing } = options); },
    counters: () => ({ downloads, requests }) };
}

test("正式插件从同一 GitHub Release 获取，预览后更新安装版，检查本身不改安装内容", async (t) => {
  const f = await fixture(t);
  const userHome = path.join(f.root, "user");
  await mkdir(userHome);
  const ops = new AssetOperations(f.library, path.join(f.root, "assets"), { userHome, codexHome: path.join(userHome, ".codex") });
  const first = await ops.preview("install", "zhishu-ui-design@2.1.0", "antigravity");
  const installed = await ops.apply(first.token);
  const old = installed.find((item) => item.sourceKey === "zhishu-ui-design@2.1.0");
  assert.ok(old);
  const destination = path.join(old.destination, "skills/ui-handoff-checklist/SKILL.md");
  const before = await readFile(destination, "utf8");
  assert.ok(!before.includes(updatedGuidance));
  const status = await f.updater.check(true);
  assert.equal(status.error, undefined);
  assert.equal(status.version, "2.1.1");
  assert.equal(await readFile(destination, "utf8"), before);
  const sources = await f.library.list();
  assert.equal(sources.filter((item) => item.version === "2.1.1").length, 6);
  const preview = await ops.preview("update", "zhishu-ui-design@2.1.1", "antigravity", old.id);
  assert.ok(preview.changes.some((item) => item.path.includes("ui-handoff-checklist") && item.after?.includes(updatedGuidance)));
  await ops.apply(preview.token);
  assert.ok((await readFile(destination, "utf8")).includes(updatedGuidance));
});

test("已审阅计划使用固定快照，后续检查新版本不替换它；重启离线保留可验证版本", async (t) => {
  const f = await fixture(t);
  assert.equal((await f.updater.check(true)).error, undefined);
  const snapshot = await f.library.snapshot("zhishu-ui-design@2.1.1");
  f.set({ version: "2.1.2" });
  assert.equal((await f.updater.check(true)).version, "2.1.2");
  assert.equal((await f.library.snapshot("zhishu-ui-design@2.1.1")).receipt.sourceDigest, snapshot.receipt.sourceDigest);
  const library = new PluginLibrary(path.join(f.root, "imports"), [f.builtin]);
  const restart = new PluginUpdates(f.directory, library, f.fetcher);
  assert.equal((await restart.initialize()).version, "2.1.2");
  f.set({ offline: true });
  const status = await restart.check(true);
  assert.match(status.error, /离线/);
  assert.equal(status.version, "2.1.2");
  assert.equal(status.checkedAt, undefined);
  assert.ok((await library.list()).some((p) => p.version === "2.1.2"));
});

test("未发布插件包、网络错误、摘要不符不伪报最新，不替换现有目录", async (t) => {
  const f = await fixture(t);
  f.set({ missing: true });
  assert.match((await f.updater.check(true)).error, /缺少 zhishu-plugins/);
  assert.equal((await f.library.list()).length, 6);
  f.set({ missing: false, badDigest: true });
  assert.match((await f.updater.check(true)).error, /SHA-256/);
  f.set({ badDigest: false });
  assert.equal((await f.updater.check(true)).error, undefined);
  const pointer = await readFile(path.join(f.directory, "current.json"));
  const downloads = f.counters().downloads;
  f.set({ badDigest: true });
  assert.match((await f.updater.check(true)).error, /同版本资产可能已被替换/);
  assert.equal(f.counters().downloads, downloads);
  f.set({ version: "2.1.0", badDigest: false });
  assert.match((await f.updater.check(true)).error, /拒绝自动降级/);
  assert.deepEqual(await readFile(path.join(f.directory, "current.json")), pointer);
});

test("缓存漂移不能作为官方插件安装；并发检查复用同一次下载", async (t) => {
  const f = await fixture(t);
  const [a, b] = await Promise.all([f.updater.check(true), f.updater.check(true)]);
  assert.equal(a.error, undefined);
  assert.deepEqual(a, b);
  assert.equal(f.counters().downloads, 1);
  const source = (await f.library.list()).find((p) => p.name === "zhishu-ui-design" && p.version === "2.1.1");
  await writeFile(path.join(source.sourceRoot, "README.md"), "unexpected change");
  assert.match((await f.updater.check(true)).error, /缓存插件已变化/);
  await assert.rejects(f.library.snapshot("zhishu-ui-design@2.1.1"));
  const fresh = new PluginUpdates(f.directory, new PluginLibrary(path.join(f.root, "imports2"), [f.builtin]), f.fetcher);
  assert.match((await fresh.initialize()).error, /缓存插件已变化/);
});
