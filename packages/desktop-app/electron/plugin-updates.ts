import { cp, lstat, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { assertAssetDirectory, assertReleaseAssetUnchanged, assertReleaseNotOlder, downloadPlugins, findLatestPluginRelease, type ReleaseInfo } from "../../core/src/index.ts";
import { PluginLibrary, PRESET_ORDER } from "./plugin-library.ts";

export interface PluginUpdateStatus {
  version?: string;
  checkedAt?: string;
  error?: string;
}
interface CatalogReceipt {
  schemaVersion: 1;
  release: ReleaseInfo;
  sourceCommit: string;
  plugins: Record<string, string>;
}
const REPOSITORY = "yadan177/ZhiShu";
const STABLE = /^\d+\.\d+\.\d+$/;
const SHA = /^sha256:[a-f0-9]{64}$/;

/** 仅缓存唯一上游正式资产；检查不会改项目规则或已安装插件。旧快照为预览保留。 */
export class PluginUpdates {
  private pending?: Promise<PluginUpdateStatus>;
  private current?: CatalogReceipt;
  private status: PluginUpdateStatus = {};
  private initialized = false;
  private lastAttempt = 0;
  constructor(private readonly directory: string, private readonly library: PluginLibrary, private readonly fetcher: typeof fetch = fetch) {}

  private folder(release: ReleaseInfo): string {
    if (!STABLE.test(release.version) || !SHA.test(release.digest)) throw new Error("插件发布记录无效");
    return path.join(this.directory, `${release.version}-${release.digest.slice(7)}`);
  }
  private async inspect(root: string, version: string): Promise<Record<string, string>> {
    await assertAssetDirectory(root);
    const result: Record<string, string> = {};
    for (const name of PRESET_ORDER) {
      const plugin = await this.library.inspect(path.join(root, "plugins", name));
      if (plugin.name !== name || plugin.version !== version || plugin.kind !== "capability-plugin" || !plugin.skills.length || plugin.runtimeDependencies.length) throw new Error(`正式插件与发布版本不匹配：${name}`);
      result[name] = plugin.sourceDigest;
    }
    return result;
  }
  private async loadCurrent(): Promise<void> {
    if (this.initialized) return;
    await assertAssetDirectory(this.directory);
    await mkdir(this.directory, { recursive: true });
    const file = path.join(this.directory, "current.json");
    const exists = await lstat(file).catch((error: NodeJS.ErrnoException) => { if (error.code === "ENOENT") return undefined; throw error; });
    if (!exists) { this.initialized = true; return; }
    try {
      const info = exists;
      if (!info.isFile() || info.isSymbolicLink() || info.size > 64 * 1024) throw new Error("插件发布记录文件无效");
      const receipt = JSON.parse(await readFile(file, "utf8")) as CatalogReceipt;
      if (receipt.schemaVersion !== 1 || !receipt.release || !/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(receipt.sourceCommit) || !receipt.plugins) throw new Error("插件发布记录无效");
      const root = this.folder(receipt.release);
      const plugins = await this.inspect(root, receipt.release.version);
      if (JSON.stringify(plugins) !== JSON.stringify(receipt.plugins)) throw new Error("缓存插件已变化，拒绝作为正式版本使用");
      this.current = receipt;
      this.library.addOfficialDirectory(path.join(root, "plugins"), plugins);
      this.status = { version: receipt.release.version };
    } catch (error) { throw error; }
    this.initialized = true;
  }
  async initialize(): Promise<PluginUpdateStatus> {
    try { await this.loadCurrent(); }
    catch (error) { this.status = { error: error instanceof Error ? error.message : "插件缓存校验失败" }; }
    return this.status;
  }
  check(force = false): Promise<PluginUpdateStatus> {
    if (this.pending) return this.pending;
    if (!force && Date.now() - this.lastAttempt < 5 * 60_000) return Promise.resolve(this.status);
    this.lastAttempt = Date.now();
    this.pending = this.refresh().finally(() => { this.pending = undefined; });
    return this.pending;
  }
  private async refresh(): Promise<PluginUpdateStatus> {
    try {
      await this.loadCurrent();
      const release = await findLatestPluginRelease(REPOSITORY, this.fetcher);
      if (this.current) {
        assertReleaseNotOlder({ sourceVersion: this.current.release.version }, release);
        assertReleaseAssetUnchanged({ sourceVersion: this.current.release.version, sourceDigest: this.current.release.digest }, release);
        // 每次核验当前快照，不能用上一次成功掩盖后续文件漂移。
        const actual = await this.inspect(this.folder(this.current.release), this.current.release.version);
        if (JSON.stringify(actual) !== JSON.stringify(this.current.plugins)) throw new Error("缓存插件已变化，拒绝更新");
      }
      if (!this.current || release.digest !== this.current.release.digest) {
        const downloaded = await downloadPlugins(release, this.fetcher);
        let staging: string | undefined;
        try {
          const plugins = await this.inspect(downloaded.sourceRoot, release.version);
          const receipt: CatalogReceipt = { schemaVersion: 1, release, sourceCommit: downloaded.sourceCommit, plugins };
          const target = this.folder(release);
          const existing = await lstat(target).catch((error: NodeJS.ErrnoException) => { if (error.code === "ENOENT") return undefined; throw error; });
          if (existing) {
            if (JSON.stringify(await this.inspect(target, release.version)) !== JSON.stringify(plugins)) throw new Error("已存在的插件快照与发布内容不一致");
          } else {
            staging = await mkdtemp(path.join(this.directory, ".download-"));
            await cp(downloaded.sourceRoot, path.join(staging, "source"), { recursive: true, errorOnExist: true, force: false });
            await rename(path.join(staging, "source"), target);
          }
          if (JSON.stringify(await this.inspect(target, release.version)) !== JSON.stringify(plugins)) throw new Error("插件复制后校验失败");
          // 只有完整校验后才切换目录；失败时保留上一版本供预览和安装。
          const pointer = path.join(this.directory, `.current-${process.pid}-${Date.now()}.json`);
          try {
            await writeFile(pointer, JSON.stringify(receipt, null, 2), { flag: "wx", mode: 0o600 });
            await rename(pointer, path.join(this.directory, "current.json"));
          } finally { await rm(pointer, { force: true }); }
          this.current = receipt;
          this.library.addOfficialDirectory(path.join(target, "plugins"), plugins);
        } finally {
          if (staging) await rm(staging, { recursive: true, force: true });
          await downloaded.cleanup();
        }
      }
      this.status = { version: release.version, checkedAt: new Date().toISOString() };
    } catch (error) {
      this.status = { ...(this.current ? { version: this.current.release.version } : {}), error: `插件版本检查未完成：${error instanceof Error ? error.message : "网络或发布校验失败"}` };
    }
    return this.status;
  }
}
