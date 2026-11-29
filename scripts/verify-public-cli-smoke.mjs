import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { requiresBundledLicense } from "./release-policy.mjs";

const repository = fileURLToPath(new URL("../", import.meta.url));
const packageInfo = JSON.parse(await readFile(path.join(repository, "packages/cli/package.json"), "utf8"));
const fromNpm = process.argv.includes("--from-npm");
const fromRelease = process.argv.includes("--from-release");
assert.ok(!(fromNpm && fromRelease), "npm 与 GitHub Release 安装模式不能同时使用");
const expectedVersion = process.argv.slice(2).find((argument) => !["--from-npm", "--from-release"].includes(argument)) ?? packageInfo.version;
if (!/^\d+\.\d+\.\d+$/.test(expectedVersion)) {
  throw new Error("需要稳定版号，例如 0.1.0");
}

function run(executable, args, cwd = repository) {
  const result = spawnSync(executable, args, { cwd, encoding: "utf8", timeout: 120_000 });
  assert.equal(result.status, 0, `${executable} ${args.join(" ")}\n${result.stdout}\n${result.stderr}`);
  return result.stdout;
}

const npmCli = process.env.npm_execpath;
assert.ok(npmCli, "请通过 npm run smoke:public、smoke:release 或 smoke:npm 启动");
const root = await mkdtemp(path.join(os.tmpdir(), "zhishu-public-smoke-"));

try {
  const install = path.join(root, "installed");
  if (fromNpm) {
    run(process.execPath, [npmCli, "install", "--prefix", install, `zhishu@${expectedVersion}`, "--ignore-scripts", "--no-audit", "--no-fund", "--prefer-online"]);
  } else if (fromRelease) {
    const tag = `v${expectedVersion}`, filename = `zhishu-${expectedVersion}.tgz`;
    const response = await fetch(`https://api.github.com/repos/yadan177/ZhiShu/releases/tags/${tag}`, { signal: AbortSignal.timeout(30_000) });
    assert.equal(response.status, 200, "CLI Release 查询失败");
    const release = await response.json();
    assert.equal(release.tag_name, tag);
    assert.ok(!release.draft && !release.prerelease, "CLI 必须来自正式稳定版 Release");
    const asset = release.assets?.find((item) => item.name === filename);
    assert.ok(asset, `Release 缺少 ${filename}`);
    assert.equal(asset.browser_download_url, `https://github.com/yadan177/ZhiShu/releases/download/${tag}/${filename}`);
    assert.match(asset.digest, /^sha256:[a-f0-9]{64}$/);
    assert.ok(Number.isSafeInteger(asset.size) && asset.size > 0 && asset.size <= 50 * 1024 * 1024, "CLI 归档大小无效");
    const download = await fetch(asset.browser_download_url, { signal: AbortSignal.timeout(60_000) });
    assert.equal(download.status, 200, "CLI 归档下载失败");
    const bytes = Buffer.from(await download.arrayBuffer());
    assert.equal(bytes.length, asset.size);
    assert.equal(`sha256:${createHash("sha256").update(bytes).digest("hex")}`, asset.digest, "CLI 归档 SHA-256 不一致");
    const archive = path.join(root, filename);
    await writeFile(archive, bytes);
    run(process.execPath, [npmCli, "install", "--prefix", install, archive, "--ignore-scripts", "--no-audit", "--no-fund"]);
  } else {
    const packed = JSON.parse(run(process.execPath, [npmCli, "pack", "--workspace", "zhishu", "--pack-destination", root, "--json"]));
    const archive = path.join(root, packed[0].filename);
    run(process.execPath, [npmCli, "install", "--prefix", install, archive, "--ignore-scripts", "--no-audit", "--no-fund"]);
  }
  const cli = path.join(install, "node_modules", "zhishu", "dist", "index.js");
  assert.equal(run(process.execPath, [cli, "--version"]).trim(), expectedVersion);
  assert.equal(run(process.execPath, [npmCli, "exec", "--prefix", install, "--", "zhishu", "--version"]).trim(), expectedVersion);

  const fixtures = [
    { name: "go", marker: "go.mod", content: "module example.com/smoke\n\ngo 1.22\n", packs: ["common", "go", "project-docs/go"] },
    { name: "typescript", marker: "tsconfig.json", content: "{}\n", packs: ["common", "javascript", "typescript", "project-docs/js-ts"] },
    { name: "unity", marker: path.join("ProjectSettings", "ProjectVersion.txt"), content: "m_EditorVersion: 2022.3.0f1\n", packs: ["common", "unity", "project-docs/unity"] },
  ];
  let sourceIdentity;

  for (const fixture of fixtures) {
    const project = path.join(root, fixture.name);
    const marker = path.join(project, fixture.marker);
    await mkdir(path.dirname(marker), { recursive: true });
    await writeFile(marker, fixture.content);
    const detection = JSON.parse(run(process.execPath, [cli, "detect", project]));
    assert.ok(detection.stacks.some((stack) => stack.id === fixture.name), `${fixture.name} 技术栈识别失败`);
    run(process.execPath, [cli, "init", project]);

    const lock = JSON.parse(await readFile(path.join(project, ".agent-rules.lock.json"), "utf8"));
    assert.equal(lock.sourceType, "github");
    assert.equal(lock.source, "yadan177/ZhiShu");
    assert.equal(lock.sourceVersion, expectedVersion);
    assert.match(lock.sourceDigest, /^sha256:[a-f0-9]{64}$/);
    assert.match(lock.sourceCommit, /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/);
    const identity = [lock.sourceVersion, lock.sourceDigest, lock.sourceCommit];
    if (sourceIdentity) assert.deepEqual(identity, sourceIdentity, "工程应使用同一个正式 Release");
    sourceIdentity = identity;
    for (const pack of fixture.packs) assert.ok(lock.rulepacks[pack], `${fixture.name} 缺少规则包 ${pack}`);
    if (requiresBundledLicense(expectedVersion)) {
      assert.equal(await readFile(path.join(project, ".agent-rules", "LICENSE"), "utf8"), await readFile(path.join(repository, "LICENSE"), "utf8"), `${fixture.name} 未安装对应的规则源许可文本`);
      assert.ok(Object.hasOwn(lock.managedFiles, ".agent-rules/LICENSE"), `${fixture.name} 锁文件未记录规则源许可文本`);
    }

    assert.match(run(process.execPath, [cli, "validate", project]), /验证通过/);
    assert.match(run(process.execPath, [cli, "check", project]), /最新版本/);
    run(process.execPath, [cli, "diff", project]);
    run(process.execPath, [cli, "update", project, "--apply"]);
    assert.deepEqual(JSON.parse(await readFile(path.join(project, ".agent-rules.lock.json"), "utf8")), lock);
    assert.match(run(process.execPath, [cli, "validate", project]), /验证通过/);
    console.log(`${fixture.name}: ${fromNpm ? "npm 包与" : fromRelease ? "正式 CLI 安装包与" : "本地打包 CLI 和"}公开 Release ${expectedVersion} 的同版本检查通过`);
  }
} finally {
  await rm(root, { recursive: true, force: true });
}
