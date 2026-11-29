import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { c } from "tar";
import test from "node:test";
const { checkImprovementPublication } = createRequire(import.meta.url)("../build/improvement-publication.cjs");
const merge = "a".repeat(40), commit = "b".repeat(40), version = "2.1.1";
const item = { pr: { state: "MERGED", mergeCommit: merge }, changes: [{ targetPath: "rulepacks/common/entry.md" }, { targetPath: "plugins/demo/skills/demo/SKILL.md" }] };
async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), "zhishu-published-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(path.join(root, "rulepacks/common"), { recursive: true });
  await mkdir(path.join(root, "plugins/demo"), { recursive: true });
  await writeFile(path.join(root, "rulepacks/common/pack.json"), "{}");
  await writeFile(path.join(root, "plugins/demo/plugin.json"), "{}");
  await writeFile(path.join(root, "LICENSE"), "fixture license");
  await writeFile(path.join(root, "zhishu-release.json"), JSON.stringify({ schemaVersion: 1, version, sourceCommit: commit }));
  const assets = [];
  for (const name of ["rulepacks", "plugins"]) {
    const file = path.join(root, `${name}.tgz`);
    await c({ gzip: true, file, cwd: root }, ["LICENSE", "zhishu-release.json", name]);
    const bytes = await readFile(file);
    assets.push({ name: `zhishu-${name}.tar.gz`, digest: `sha256:${createHash("sha256").update(bytes).digest("hex")}`, size: bytes.length,
      browser_download_url: `https://github.com/yadan177/ZhiShu/releases/download/v${version}/zhishu-${name}.tar.gz`, bytes });
  }
  let status = "ahead", pluginMissing = false, offline = false;
  const fetcher = async (url) => {
    if (offline) throw new Error("offline");
    if (url.endsWith("/releases/latest")) return Response.json({ tag_name: `v${version}`, assets: assets.filter(a => !pluginMissing || a.name.includes("rulepacks")).map(({bytes, ...rest}) => rest) });
    if (url.includes("/compare/")) { assert.ok(url.endsWith(`${merge}...${commit}`)); return Response.json({ status }); }
    const asset = assets.find(a => a.browser_download_url === url);
    assert.ok(asset);
    return new Response(asset.bytes);
  };
  return { fetcher, set(o) { ({ status = status, pluginMissing = pluginMissing, offline = offline } = o); } };
}
test("合并、规则已发布和插件已发布分别验证，不把 main 合并等同于发布", async (t) => {
  const f = await fixture(t);
  f.set({ status: "behind" });
  const pending = await checkImprovementPublication(item, f.fetcher);
  assert.equal(pending.rules, undefined); assert.equal(pending.plugins, undefined); assert.equal(pending.error, undefined);
  f.set({ status: "ahead" });
  const released = await checkImprovementPublication(item, f.fetcher);
  assert.deepEqual(released.rules, { version, sourceCommit: commit });
  assert.deepEqual(released.plugins, released.rules);
  f.set({ pluginMissing: true });
  const partial = await checkImprovementPublication(item, f.fetcher);
  assert.ok(partial.rules); assert.equal(partial.plugins, undefined); assert.match(partial.error, /缺少 zhishu-plugins/);
});
test("没有合并提交、网络错误和无法证明包含的分支不伪报发布", async (t) => {
  const f = await fixture(t);
  assert.match((await checkImprovementPublication({ ...item, pr: { state: "OPEN" } }, f.fetcher)).error, /合并提交/);
  f.set({ status: "diverged" });
  assert.equal((await checkImprovementPublication(item, f.fetcher)).rules, undefined);
  f.set({ offline: true });
  const failed = await checkImprovementPublication(item, f.fetcher);
  assert.equal(failed.rules, undefined); assert.equal(failed.plugins, undefined); assert.match(failed.error, /offline/);
});
