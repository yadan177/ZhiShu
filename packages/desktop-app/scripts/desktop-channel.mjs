import { createHash, randomUUID } from "node:crypto";
import { createReadStream, constants } from "node:fs";
import { chmod, copyFile, lstat, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const filenames = (version) => [`ZhiShu-Desktop-${version}-macOS-arm64.dmg`, `ZhiShu-Desktop-${version}-Windows-x64.exe`];
const encode = (value) => `${JSON.stringify(value, null, 2)}\n`;

async function digest(file) {
  const stat = await lstat(file);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size <= 0 || stat.size > 512 * 1024 * 1024) throw new Error(`非法资产: ${path.basename(file)}`);
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return { size: stat.size, sha256: hash.digest("hex") };
}

async function directory(dir) {
  await mkdir(dir, { recursive: true });
  const stat = await lstat(dir);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error(`拒绝非普通目录: ${dir}`);
}

export async function buildDesktopChannel({ version, sourceCommit, assetsDir }) {
  if (!versionPattern.test(version) || version.split(".").some((part) => !Number.isSafeInteger(Number(part))) || !/^[a-f0-9]{40}$/.test(sourceCommit)) throw new Error("版本或来源提交无效");
  const assets = [];
  for (const name of filenames(version)) assets.push({ name, ...await digest(path.join(assetsDir, name)) });
  const manifest = { schemaVersion: 1, version, sourceCommit, assets };
  return { manifest, json: encode(manifest), sums: assets.map((a) => `${a.sha256}  ${a.name}\n`).join("") };
}

async function writeNewOrSame(file, content) {
  try {
    await writeFile(file, content, { flag: "wx", mode: 0o644 });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    const stat = await lstat(file);
    if (!stat.isFile() || stat.isSymbolicLink() || await readFile(file, "utf8") !== content) throw new Error(`拒绝覆盖不同内容: ${file}`);
  }
}

/** 所有资产先校验，完整版本目录就绪后才原子切换最新清单；不覆盖历史版本。 */
export async function publishDesktopChannel({ assetsDir, publicRoot, release }) {
  if (!path.isAbsolute(publicRoot)) throw new Error("公开目录必须使用绝对路径");
  await directory(publicRoot);
  await directory(path.join(publicRoot, "updates"));
  const lock = path.join(publicRoot, "updates", ".publish.lock");
  await writeFile(lock, `${process.pid}\n`, { flag: "wx", mode: 0o600 });
  try {
    return await publishDesktopChannelLocked({ assetsDir, publicRoot, release });
  } finally { await rm(lock, { force: true }); }
}

async function publishDesktopChannelLocked({ assetsDir, publicRoot, release }) {
  const provided = JSON.parse(await readFile(path.join(assetsDir, "desktop.json"), "utf8"));
  const built = await buildDesktopChannel({ version: provided.version, sourceCommit: provided.sourceCommit, assetsDir });
  if (provided.schemaVersion !== 1 || encode(provided) !== built.json || await readFile(path.join(assetsDir, "SHA256SUMS.txt"), "utf8") !== built.sums) throw new Error("版本清单与实际资产不一致");
  const version = built.manifest.version;
  const tag = `desktop-v${version}`;
  if (!release || release.tag_name !== tag || release.draft !== false || release.prerelease !== false || !Array.isArray(release.assets)) throw new Error("仅允许同步相同版本的正式 GitHub Release");
  const names = [...filenames(version), "SHA256SUMS.txt", "desktop.json"];
  for (const name of names) {
    const matches = release.assets.filter((asset) => asset.name === name);
    const actual = await digest(path.join(assetsDir, name));
    if (matches.length !== 1 || matches[0].size !== actual.size || matches[0].digest !== `sha256:${actual.sha256}`) throw new Error(`正式 Release 摘要不匹配: ${name}`);
  }
  if (!path.isAbsolute(publicRoot)) throw new Error("公开目录必须使用绝对路径");
  await directory(publicRoot);
  await directory(path.join(publicRoot, "releases"));
  await directory(path.join(publicRoot, "updates"));
  const latest = path.join(publicRoot, "updates", "desktop.json");
  try {
    const stat = await lstat(latest);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error("最新清单不是普通文件");
    const previous = JSON.parse(await readFile(latest, "utf8"));
    if (previous.schemaVersion !== 1 || !versionPattern.test(previous.version)) throw new Error("拒绝替换未知最新清单");
    const current = version.split(".").map(Number);
    const old = previous.version.split(".").map(Number);
    const different = current.findIndex((n, i) => n !== old[i]);
    if (different >= 0 && current[different] < old[different]) throw new Error("拒绝降级国内更新通道");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const target = path.join(publicRoot, "releases", tag);
  let exists = false;
  try { await lstat(target); exists = true; } catch (error) { if (error.code !== "ENOENT") throw error; }
  if (exists) {
    const stat = await lstat(target);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error("版本目录无效");
    for (const name of names) {
      const old = await digest(path.join(target, name));
      const next = await digest(path.join(assetsDir, name));
      if (old.sha256 !== next.sha256 || old.size !== next.size) throw new Error(`拒绝覆盖已发布版本: ${name}`);
    }
  } else {
    const staged = await mkdtemp(path.join(assetsDir, ".publish-"));
    try {
      for (const name of names) {
        const to = path.join(staged, name);
        await copyFile(path.join(assetsDir, name), to, constants.COPYFILE_EXCL);
        const official = release.assets.find((asset) => asset.name === name);
        if (`sha256:${(await digest(to)).sha256}` !== official.digest) throw new Error("复制后资产校验失败");
        await chmod(to, 0o644);
      }
      await chmod(staged, 0o755);
      await rename(staged, target);
    } finally { await rm(staged, { recursive: true, force: true }); }
  }
  const pending = path.join(assetsDir, `.latest-${randomUUID()}.json`);
  try {
    await writeFile(pending, built.json, { flag: "wx", mode: 0o644 });
    await rename(pending, latest);
  } finally { await rm(pending, { force: true }); }
  return built.manifest;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const { values, positionals } = parseArgs({ allowPositionals: true, options: {
      version: { type: "string" }, "source-commit": { type: "string" }, "assets-dir": { type: "string" },
      "public-root": { type: "string" }, "release-json": { type: "string" },
    } });
    const assetsDir = path.resolve(values["assets-dir"] ?? ".");
    if (positionals[0] === "build") {
      const built = await buildDesktopChannel({ version: values.version, sourceCommit: values["source-commit"], assetsDir });
      await writeNewOrSame(path.join(assetsDir, "SHA256SUMS.txt"), built.sums);
      await writeNewOrSame(path.join(assetsDir, "desktop.json"), built.json);
      console.log(`桌面版本清单已生成: ${built.manifest.version}`);
    } else if (positionals[0] === "publish" && values["public-root"] && values["release-json"]) {
      const release = JSON.parse(await readFile(values["release-json"], "utf8"));
      const manifest = await publishDesktopChannel({ assetsDir, publicRoot: values["public-root"], release });
      console.log(`国内桌面更新通道已切换: ${manifest.version}`);
    } else throw new Error("使用 build --version --source-commit --assets-dir，或 publish --assets-dir --public-root --release-json");
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
