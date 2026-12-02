import { createHash, randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { chmod, lstat, mkdir, open, readdir, rename, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { assertAssetDirectory, readAssetFiles, type AssetFiles } from "../../core/src/user-assets.ts";
import type { DocsListResult, DocsSyncStatus, OfficialDoc, OfficialDocMetadata, DocSearchHit } from "../src/types.ts";

export interface DocsServiceOptions { sourceDir: string; userHome?: string; devProfile?: string; targetDir?: string }
const RECEIPT = ".zhishu-docs.json";
const hash = (content: Uint8Array | string): string => createHash("sha256").update(content).digest("hex");
const object = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const snapshotDigest = (files: AssetFiles): string => hash(JSON.stringify([...files].sort(([a], [b]) => a.localeCompare(b)).map(([name, data]) => [name, hash(data), (data as Buffer & { assetFileMode?: number }).assetFileMode])));

async function present(file: string): Promise<boolean> {
  try { await lstat(file); return true; } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return false; throw error; }
}

async function sourceText(file: string): Promise<string> {
  await assertAssetDirectory(path.dirname(file));
  const info = await lstat(file);
  if (!info.isFile() || info.isSymbolicLink() || info.size > 1024 * 1024) throw new Error("官方文档不是普通文件或超过读取上限");
  const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const data = await handle.readFile();
    if (data.length > 1024 * 1024) throw new Error("官方文档超过读取上限");
    return data.toString("utf8");
  } finally { await handle.close(); }
}

function unquote(value: string): string {
  const text = value.trim();
  if (text.startsWith('"')) {
    try { const result: unknown = JSON.parse(text); if (typeof result === "string") return result; } catch {
      // 非 JSON 引号字符串按普通标量处理。
    }
  }
  return text.replace(/^'(.*)'$/, "$1");
}

/** 解析官方文档使用的少量 frontmatter 字段，正文保留 Markdown，不转为 HTML。 */
function parseDoc(filename: string, text: string): Omit<OfficialDoc, "localPath"> {
  const header = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
  if (!header?.[1]) throw new Error(`官方文档缺少 frontmatter：${filename}`);
  const fields: Record<string, string> = {};
  const keywords: string[] = [];
  let inKeywords = false;
  for (const line of header[1].split(/\r?\n/)) {
    const field = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (field?.[1] && field[2] !== undefined) {
      inKeywords = field[1] === "keywords";
      fields[field[1]] = unquote(field[2]);
      if (inKeywords && field[2].trim().startsWith("[")) keywords.push(...field[2].trim().slice(1, -1).split(",").map(unquote).filter(Boolean));
    } else if (inKeywords) {
      const item = /^\s+-\s+(.+)$/.exec(line)?.[1];
      if (item) keywords.push(unquote(item));
    }
  }
  if (!fields.title || !fields.summary) throw new Error(`官方文档缺少 title/summary：${filename}`);
  return { slug: filename.slice(0, -3), filename, title: fields.title, summary: fields.summary, keywords, markdown: text.slice(header[0].length).trimStart() };
}

/** 离线权威源与本机受管只读副本；查询不写盘，也不隐式触发同步。 */
export class DocsService {
  readonly targetDir: string;
  private syncStatus: DocsSyncStatus;
  private syncing?: Promise<DocsSyncStatus>;

  constructor(private readonly options: DocsServiceOptions) {
    const profile = options.devProfile ?? process.env.ZHISHU_DEV_PROFILE;
    if (profile && !path.isAbsolute(profile)) throw new Error("开发验证目录必须是绝对路径");
    this.targetDir = options.targetDir ?? path.join(profile ? path.join(profile, "user-home") : options.userHome ?? os.homedir(), ".zhishu/docs");
    if (!path.isAbsolute(this.targetDir) || !path.isAbsolute(options.sourceDir)) throw new Error("文档目录必须是绝对路径");
    const nested = (a: string, b: string): boolean => { const relative = path.relative(a, b); return !relative || (!relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative)); };
    if (nested(options.sourceDir, this.targetDir) || nested(this.targetDir, options.sourceDir)) throw new Error("文档同步目标与官方源目录不能重叠");
    this.syncStatus = { status: "not-synced", targetDir: this.targetDir, updated: [], unchanged: [] };
  }

  private async load(): Promise<{ docs: Array<Omit<OfficialDoc, "localPath">>; files: Map<string, Buffer> }> {
    await assertAssetDirectory(this.options.sourceDir);
    const names = (await readdir(this.options.sourceDir)).filter((name) => /^0[1-5]-[^/\\]+\.md$/.test(name)).sort();
    if (names.length !== 5 || new Set(names.map((name) => name.slice(0, 2))).size !== 5) throw new Error("官方产品文档必须包含 01～05 五篇正文");
    const docs: Array<Omit<OfficialDoc, "localPath">> = [];
    const files = new Map<string, Buffer>();
    files.set("llms.txt", Buffer.from(await sourceText(path.join(this.options.sourceDir, "llms.txt"))));
    for (const name of names) {
      const text = await sourceText(path.join(this.options.sourceDir, name));
      files.set(name, Buffer.from(text));
      docs.push(parseDoc(name, text));
    }
    return { docs, files };
  }

  async list(): Promise<DocsListResult> {
    const { docs, files } = await this.load();
    await this.verifySync(files);
    return { documents: docs.map(({ markdown: _body, ...metadata }) => metadata), aiIndexPath: path.join(this.targetDir, "llms.txt"), sync: { ...this.syncStatus, updated: [...this.syncStatus.updated], unchanged: [...this.syncStatus.unchanged] } };
  }

  async read(slug: string): Promise<OfficialDoc> {
    if (typeof slug !== "string" || slug.length > 200 || /[/\\\0]/.test(slug)) throw new Error("文档标识无效");
    const { docs, files } = await this.load();
    await this.verifySync(files);
    const doc = docs.find((item) => item.slug === slug);
    if (!doc) throw new Error("未找到官方文档");
    // 同步阻断时本机副本可能已漂移，返回随应用内置的权威文件路径。
    const localPath = path.join(this.syncStatus.status === "synced" ? this.targetDir : this.options.sourceDir, doc.filename);
    return { ...doc, localPath };
  }

  async search(query: string): Promise<DocSearchHit[]> {
    if (typeof query !== "string" || query.length > 300 || /\0/.test(query)) throw new Error("文档搜索参数无效");
    const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return [];
    const { docs } = await this.load();
    return docs.flatMap(({ markdown, ...document }) => {
      const metadata = `${document.title} ${document.summary} ${document.keywords.join(" ")}`.toLocaleLowerCase();
      const body = markdown.toLocaleLowerCase();
      if (!terms.every((term) => metadata.includes(term) || body.includes(term))) return [];
      const positions = terms.map((term) => body.indexOf(term)).filter((value) => value >= 0);
      const start = positions.length ? Math.max(0, Math.min(...positions) - 55) : 0;
      return [{ document, snippet: `${start ? "…" : ""}${markdown.slice(start, start + 220).replace(/\s+/g, " ")}${markdown.length > start + 220 ? "…" : ""}` }];
    });
  }

  private async verifySync(files: Map<string, Buffer>): Promise<void> {
    if (this.syncStatus.status !== "synced") return;
    try {
      const current = await readAssetFiles(this.targetDir);
      if ([...files].some(([name, data]) => !current.get(name)?.equals(data))) throw new Error("changed");
    } catch {
      this.syncStatus = { status: "blocked", targetDir: this.targetDir, updated: [], unchanged: [], message: "本机文档副本已变化或不可安全读取，请重新同步；正文仍来自内置源" };
    }
  }

  syncAiDocsToHome(targetDir?: string): Promise<DocsSyncStatus> {
    if (targetDir !== undefined && path.resolve(targetDir) !== path.resolve(this.targetDir)) return new DocsService({ ...this.options, targetDir }).syncAiDocsToHome();
    if (!this.syncing) this.syncing = this.sync().finally(() => { this.syncing = undefined; });
    return this.syncing;
  }

  private async sync(): Promise<DocsSyncStatus> {
    const status: DocsSyncStatus = { status: "error", targetDir: this.targetDir, updated: [], unchanged: [] };
    let lock: string | undefined;
    let staging: string | undefined;
    let backup: string | undefined;
    let movedOld = false;
    let committed = false;
    try {
      const { files } = await this.load();
      await assertAssetDirectory(this.targetDir);
      const before = await readAssetFiles(this.targetDir);
      const receiptBytes = before.get(RECEIPT);
      let managed: Record<string, unknown> = {};
      if (receiptBytes) {
        const receipt: unknown = JSON.parse(receiptBytes.toString("utf8"));
        if (!object(receipt) || receipt.schemaVersion !== 1 || !object(receipt.files) || Object.entries(receipt.files).some(([name, digest]) => !files.has(name) || typeof digest !== "string" || !/^[a-f0-9]{64}$/.test(digest))) throw new Error("文档同步回执损坏");
        managed = receipt.files;
      }
      const conflicts: string[] = [];
      for (const [name, content] of files) {
        const current = before.get(name);
        if (current?.equals(content)) { status.unchanged.push(name); continue; }
        if (current && (!Object.hasOwn(managed, name) || hash(current) !== managed[name])) conflicts.push(name);
        if (!current && Object.hasOwn(managed, name)) conflicts.push(name);
        status.updated.push(name);
      }
      if (conflicts.length) {
        status.status = "blocked";
        status.message = `检测到未知或漂移文档，未覆盖：${conflicts.join("、")}`;
        status.updated = [];
        return this.syncStatus = status;
      }
      const nextReceipt = Buffer.from(`${JSON.stringify({ schemaVersion: 1, files: Object.fromEntries([...files].map(([name, content]) => [name, hash(content)])) }, null, 2)}\n`);
      if (!status.updated.length && receiptBytes?.equals(nextReceipt)) { status.status = "synced"; return this.syncStatus = status; }
      const parent = path.dirname(this.targetDir);
      await assertAssetDirectory(parent);
      await mkdir(parent, { recursive: true, mode: 0o700 });
      const lockPath = path.join(parent, `.${path.basename(this.targetDir)}-sync-lock`);
      // 中断或未知写入者留下的锁也必须阻断，不能擅自清除。
      await mkdir(lockPath, { mode: 0o700 });
      lock = lockPath;
      if (snapshotDigest(await readAssetFiles(this.targetDir)) !== snapshotDigest(before)) throw new Error("文档目标在差异检查后发生变化");
      staging = path.join(parent, `.docs-stage-${randomUUID()}`);
      backup = path.join(parent, `.docs-backup-${randomUUID()}`);
      await mkdir(staging, { mode: 0o700 });
      const next = new Map(before);
      for (const [name, data] of files) next.set(name, data);
      next.set(RECEIPT, nextReceipt);
      for (const [name, data] of next) {
        const target = path.join(staging, name);
        await mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
        const mode = files.has(name) ? 0o444 : name === RECEIPT ? 0o600 : (data as Buffer & { assetFileMode?: number }).assetFileMode ?? 0o600;
        await writeFile(target, data, { flag: "wx", mode });
        if (process.platform !== "win32") await chmod(target, mode);
      }
      await assertAssetDirectory(parent);
      if (snapshotDigest(await readAssetFiles(this.targetDir)) !== snapshotDigest(before)) throw new Error("文档目标在写入前发生变化");
      if (await present(this.targetDir)) { await rename(this.targetDir, backup); movedOld = true; }
      await rename(staging, this.targetDir);
      committed = true;
      status.status = "synced";
      if (movedOld) await rm(backup, { recursive: true, force: true });
    } catch (error) {
      if (movedOld && !committed && backup) await rename(backup, this.targetDir);
      status.status = /链接|漂移|变化|回执|EEXIST/.test(error instanceof Error ? error.message : "") ? "blocked" : "error";
      status.message = status.status === "blocked" ? "文档同步被漂移、链接或写锁阻断，已保留原文件" : "内置文档同步失败，仍可读取随应用内置的文档";
      status.updated = [];
    } finally {
      if (staging) await rm(staging, { recursive: true, force: true });
      if (lock) await rm(lock, { recursive: true, force: true });
    }
    return this.syncStatus = status;
  }
}

/** 工具与测试的独立入口；Electron 启动时显式传入打包资源目录。 */
export function syncAiDocsToHome(targetDir?: string, options?: DocsServiceOptions): Promise<DocsSyncStatus> {
  return new DocsService(options ?? { sourceDir: path.resolve(process.cwd(), "项目文档/产品文档/官方产品文档"), targetDir }).syncAiDocsToHome(targetDir);
}
