import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, writeFile, mkdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { buildDesktopChannel, publishDesktopChannel } from "../scripts/desktop-channel.mjs";

async function fixture(t, version = "2.3.2") {
  const root = await mkdtemp(path.join(os.tmpdir(), "zhishu-channel-publish-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const assetsDir = path.join(root, "staging");
  const publicRoot = path.join(root, "public");
  await mkdir(assetsDir);
  for (const suffix of ["macOS-arm64.dmg", "Windows-x64.exe"]) await writeFile(path.join(assetsDir, `ZhiShu-Desktop-${version}-${suffix}`), `official:${version}:${suffix}`);
  const built = await buildDesktopChannel({ version, sourceCommit: "a".repeat(40), assetsDir });
  await writeFile(path.join(assetsDir, "desktop.json"), built.json);
  await writeFile(path.join(assetsDir, "SHA256SUMS.txt"), built.sums);
  const release = { tag_name: `desktop-v${version}`, draft: false, prerelease: false, assets: [] };
  for (const name of [...built.manifest.assets.map((a) => a.name), "SHA256SUMS.txt", "desktop.json"]) {
    const data = await readFile(path.join(assetsDir, name));
    release.assets.push({ name, size: data.length, digest: `sha256:${createHash("sha256").update(data).digest("hex")}` });
  }
  return { assetsDir, publicRoot, release, built };
}

test("国内发布完整核对官方四项资产，再切换最新清单，重复发布相同内容可安全执行", async (t) => {
  const f = await fixture(t);
  await publishDesktopChannel(f);
  assert.equal(await readFile(path.join(f.publicRoot, "updates/desktop.json"), "utf8"), f.built.json);
  const dir = path.join(f.publicRoot, "releases/desktop-v2.3.2");
  assert.equal((await readdir(dir)).length, 4);
  await publishDesktopChannel(f);
  assert.equal(await readFile(path.join(dir, "SHA256SUMS.txt"), "utf8"), f.built.sums);
});

test("缺少任一平台、清单伪造或 GitHub 摘要不符时保留现有通道", async (t) => {
  const f = await fixture(t);
  await publishDesktopChannel(f);
  const latest = path.join(f.publicRoot, "updates/desktop.json");
  const before = await readFile(latest, "utf8");
  f.release.assets[0].digest = `sha256:${"f".repeat(64)}`;
  await assert.rejects(publishDesktopChannel(f), /正式 Release 摘要不匹配/);
  assert.equal(await readFile(latest, "utf8"), before);
  await rm(path.join(f.assetsDir, "ZhiShu-Desktop-2.3.2-Windows-x64.exe"));
  await assert.rejects(buildDesktopChannel({ version: "2.3.2", sourceCommit: "a".repeat(40), assetsDir: f.assetsDir }), /ENOENT/);
  assert.equal(await readFile(latest, "utf8"), before);
});

test("拒绝预发布、降级、改写历史文件以及并发发布锁，失败不移动最新清单", async (t) => {
  const f = await fixture(t);
  await publishDesktopChannel(f);
  const latest = path.join(f.publicRoot, "updates/desktop.json");
  const before = await readFile(latest, "utf8");
  await assert.rejects(publishDesktopChannel({ ...f, release: { ...f.release, prerelease: true } }), /正式 GitHub Release/);
  await writeFile(latest, JSON.stringify({ schemaVersion: 1, version: "2.3.3" }));
  await assert.rejects(publishDesktopChannel(f), /拒绝降级/);
  await writeFile(latest, before);
  const published = path.join(f.publicRoot, "releases/desktop-v2.3.2", f.built.manifest.assets[0].name);
  await writeFile(published, "unexpected-existing-content");
  await assert.rejects(publishDesktopChannel(f), /拒绝覆盖已发布版本/);
  assert.equal(await readFile(latest, "utf8"), before);
  await writeFile(path.join(f.publicRoot, "updates/.publish.lock"), "another-publisher");
  await assert.rejects(publishDesktopChannel(f), /EEXIST/);
  assert.equal(await readFile(path.join(f.publicRoot, "updates/.publish.lock"), "utf8"), "another-publisher");
});
