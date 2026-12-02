import assert from "node:assert/strict";
import { build } from "esbuild";
import { after, test } from "node:test";
import { createRequire } from "node:module";
import { cp, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const source = path.join(repo, "项目文档/产品文档/官方产品文档");
const buildDir = await realpath(await mkdtemp(path.join(os.tmpdir(), "zhishu-docs-build-")));
await build({ entryPoints: [path.join(repo, "packages/desktop-app/electron/docs-service.ts")], outfile: path.join(buildDir, "docs.cjs"), bundle: true, platform: "node", format: "cjs", target: "node22", logLevel: "silent" });
const { DocsService, syncAiDocsToHome } = createRequire(import.meta.url)(path.join(buildDir, "docs.cjs"));
after(() => rm(buildDir, { recursive: true, force: true }));

async function fixture() {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), "zhishu-docs-")));
  const sourceDir = path.join(root, "source"); await cp(source, sourceDir, { recursive: true });
  const targetDir = path.join(root, "home/.zhishu/docs");
  return { root, sourceDir, targetDir, service: new DocsService({ sourceDir, targetDir }) };
}

test("离线列举/纯 Markdown 读取/标题关键词与全文搜索均使用同一内置源，读取无写盘副作用", async () => {
  const f = await fixture();
  try {
    const list = await f.service.list();
    assert.equal(list.documents.length, 5);
    assert.equal(list.sync.status, "not-synced");
    assert.equal(list.aiIndexPath, path.join(f.targetDir, "llms.txt"));
    const first = await f.service.read(list.documents[0].slug);
    assert.match(first.title, /快速开始/); assert.ok(first.keywords.includes("初始化"));
    assert.ok(!first.markdown.startsWith("---")); assert.match(first.markdown, /^# 01/);
    assert.equal(first.localPath, path.join(f.sourceDir, first.filename));
    assert.ok((await f.service.search("OAuth")).some((hit) => hit.document.slug.startsWith("03-") && hit.snippet.includes("OAuth")));
    assert.ok((await f.service.search("快速开始")).some((hit) => hit.document.slug.startsWith("01-")));
    assert.deepEqual(await f.service.search("nonexistent-unmatched-term"), []);
    assert.deepEqual(await f.service.search("  "), []);
    await assert.rejects(f.service.read("../../secret"), /标识/);
    await assert.rejects(f.service.read("unknown"), /未找到/);
    await assert.rejects(lstat(f.targetDir), /ENOENT/);
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test("llms.txt 与五篇正文以只读权限原子同步；未变化不重写，源升级保留未知文件并更新摘要回执", async () => {
  const f = await fixture();
  try {
    const result = await f.service.syncAiDocsToHome();
    assert.equal(result.status, "synced"); assert.equal(result.updated.length, 6);
    const index = path.join(f.targetDir, "llms.txt");
    assert.equal(await readFile(index, "utf8"), await readFile(path.join(f.sourceDir, "llms.txt"), "utf8"));
    if (process.platform !== "win32") {
      assert.equal((await lstat(index)).mode & 0o777, 0o444);
      assert.equal((await lstat(f.targetDir)).mode & 0o777, 0o700);
    }
    const before = await lstat(index); const receipt = await lstat(path.join(f.targetDir, ".zhishu-docs.json"));
    const unchanged = await f.service.syncAiDocsToHome();
    assert.equal(unchanged.updated.length, 0); assert.equal(unchanged.unchanged.length, 6);
    assert.equal((await lstat(index)).mtimeMs, before.mtimeMs);
    assert.equal((await lstat(path.join(f.targetDir, ".zhishu-docs.json"))).mtimeMs, receipt.mtimeMs);
    await writeFile(path.join(f.targetDir, "user-note.txt"), "private user note");
    await writeFile(path.join(f.sourceDir, "llms.txt"), `${await readFile(index, "utf8")}\nNew official entry\n`);
    const update = await f.service.syncAiDocsToHome();
    assert.equal(update.status, "synced"); assert.deepEqual(update.updated, ["llms.txt"]);
    assert.equal(await readFile(path.join(f.targetDir, "user-note.txt"), "utf8"), "private user note");
    assert.match(await readFile(index, "utf8"), /New official entry/);
    assert.equal((await f.service.read((await f.service.list()).documents[0].slug)).localPath, path.join(f.targetDir, (await f.service.list()).documents[0].filename));
    assert.deepEqual((await readdir(path.dirname(f.targetDir))).sort(), ["docs"]);
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test("未知同名文档、受管文档漂移和损坏回执均阻断；不覆盖、不遗留 staging 或锁", async () => {
  const f = await fixture();
  try {
    await mkdir(f.targetDir, { recursive: true });
    const index = path.join(f.targetDir, "llms.txt"); await writeFile(index, "unknown user file");
    assert.equal((await f.service.syncAiDocsToHome()).status, "blocked");
    assert.equal(await readFile(index, "utf8"), "unknown user file");
    await rm(index);
    assert.equal((await f.service.syncAiDocsToHome()).status, "synced");
    await rm(index); await writeFile(index, "manual drift");
    assert.equal((await f.service.syncAiDocsToHome()).status, "blocked");
    assert.equal(await readFile(index, "utf8"), "manual drift");
    const slug = (await f.service.list()).documents[0].slug;
    assert.ok((await f.service.read(slug)).localPath.startsWith(f.sourceDir));
    await writeFile(path.join(f.targetDir, ".zhishu-docs.json"), "broken receipt");
    assert.notEqual((await f.service.syncAiDocsToHome()).status, "synced");
    assert.deepEqual((await readdir(path.dirname(f.targetDir))).sort(), ["docs"]);
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test("同步写锁互斥、开发 profile 和显式 targetDir 隔离，绝不落入真实用户目录", async () => {
  const f = await fixture();
  try {
    const profile = path.join(f.root, "dev-profile");
    const isolated = new DocsService({ sourceDir: f.sourceDir, userHome: path.join(f.root, "unused-home"), devProfile: profile });
    const result = await isolated.syncAiDocsToHome();
    assert.equal(result.status, "synced");
    assert.equal(result.targetDir, path.join(profile, "user-home/.zhishu/docs"));
    await assert.rejects(lstat(path.join(f.root, "unused-home")), /ENOENT/);
    await mkdir(path.dirname(f.targetDir), { recursive: true });
    const lock = path.join(path.dirname(f.targetDir), ".docs-sync-lock"); await mkdir(lock);
    assert.equal((await f.service.syncAiDocsToHome()).status, "blocked");
    assert.ok((await lstat(lock)).isDirectory());
    await rm(lock, { recursive: true });
    assert.equal((await syncAiDocsToHome(f.targetDir, { sourceDir: f.sourceDir })).status, "synced");
    const concurrent = await Promise.all([f.service.syncAiDocsToHome(), f.service.syncAiDocsToHome()]);
    assert.ok(concurrent.every((item) => item.status === "synced"));
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test("源文件、同步文件、目标目录及其祖先符号链接全部拒绝，外部文件保持原样", { skip: process.platform === "win32" }, async () => {
  const f = await fixture();
  try {
    const outside = path.join(f.root, "outside"); await mkdir(outside); await writeFile(path.join(outside, "llms.txt"), "outside content");
    await mkdir(path.dirname(f.targetDir), { recursive: true });
    await symlink(outside, f.targetDir);
    assert.equal((await f.service.syncAiDocsToHome()).status, "blocked");
    await rm(f.targetDir);
    await mkdir(f.targetDir); await symlink(path.join(outside, "llms.txt"), path.join(f.targetDir, "llms.txt"));
    assert.equal((await f.service.syncAiDocsToHome()).status, "blocked");
    await rm(f.targetDir, { recursive: true }); await rm(path.dirname(f.targetDir), { recursive: true });
    await symlink(outside, path.dirname(f.targetDir));
    assert.equal((await f.service.syncAiDocsToHome()).status, "blocked");
    assert.equal(await readFile(path.join(outside, "llms.txt"), "utf8"), "outside content");
    assert.deepEqual(await readdir(outside), ["llms.txt"]);
    await rm(path.join(f.sourceDir, "llms.txt")); await symlink(path.join(outside, "llms.txt"), path.join(f.sourceDir, "llms.txt"));
    assert.notEqual((await f.service.syncAiDocsToHome()).status, "synced");
  } finally { await rm(f.root, { recursive: true, force: true }); }
});

test("Electron 打包资源离线携带同一官方目录的索引和五篇正文", async () => {
  const config = JSON.parse(await readFile(path.join(repo, "packages/desktop-app/package.json"), "utf8"));
  const resource = config.build.extraResources.find((item) => item.to === "docs");
  assert.ok(resource); assert.equal(path.resolve(repo, "packages/desktop-app", resource.from), source);
  assert.ok(resource.filter.includes("llms.txt")); assert.ok(resource.filter.includes("0[1-5]-*.md"));
  assert.equal((await readdir(source)).filter((name) => /^0[1-5]-.*\.md$/.test(name)).length, 5);
});
