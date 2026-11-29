import { createHash, randomUUID } from "node:crypto";
import { lstat, mkdir, open, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { assertEvolutionProposal, assertSafeEvolutionTargetPath, detectSensitiveContent, type EvolutionEvidence, type EvolutionProposal } from "./evolution.js";
import { assertAssetDirectory } from "./user-assets.js";

export type ImprovementChange = Pick<EvolutionProposal, "targetPath" | "targetKind" | "operation" | "anchorHeading" | "beforeSnippet" | "afterSnippet" | "targetBaseDigest">;
/** problem 描述现有规则/Skill 的不足与完善方案；evidence 支撑判断，changes 承载实际修改。 */
export interface ImprovementInput { title: string; problem: string; evidence: EvolutionEvidence[]; changes: ImprovementChange[] }
export type ImprovementStatus = "draft" | "queued" | "preparing" | "reviewing" | "checking" | "needs-input" | "ready" | "merged" | "closed";
export interface ImprovementFile { path: string; before: string; after: string }
export interface ImprovementCheck { name: string; passed: boolean; detail: string }
export interface ImprovementReview {
  summary: string;
  coverage: Array<{ area: "rules" | "skills" | "indexes" | "docs"; paths: string[]; reason: string }>;
  issues: string[];
  risks?: string[];
  ready: boolean;
}
export interface ImprovementPR { url: string; number: number; branch: string; destination: string; head: string; state: string; mergeCommit?: string }
export interface ImprovementPublication {
  checkedAt: string;
  rules?: { version: string; sourceCommit: string };
  plugins?: { version: string; sourceCommit: string };
  error?: string;
}
export interface Improvement extends ImprovementInput {
  schemaVersion: 1; id: string; fingerprint: string; createdAt: string; updatedAt: string;
  status: ImprovementStatus; phase?: string; error?: string; workspace?: string; baseCommit?: string;
  files?: ImprovementFile[]; checks?: ImprovementCheck[]; review?: ImprovementReview; verification?: ImprovementReview; pr?: ImprovementPR;
  reviewNotes?: string;
  publication?: ImprovementPublication;
}
const MAX_BYTES = 1024 * 1024;
function record(value: unknown): value is Record<string, unknown> { return !!value && typeof value === "object" && !Array.isArray(value); }
function bounded(value: unknown, name: string, max: number): string {
  if (typeof value !== "string" || !value.trim() || value.length > max || value.includes("\0")) throw new Error(`${name}无效或过长`);
  return value.trim();
}
/** 只接受捕获内容，不接受导入文件伪造的状态、审核结论、PR 或自动提交授权。 */
export function parseImprovementInput(value: unknown): ImprovementInput {
  if (!record(value) || Buffer.byteLength(JSON.stringify(value)) > MAX_BYTES) throw new Error("改进包格式无效或超过 1 MiB");
  const title = bounded(value.title, "标题", 120), problem = bounded(value.problem, "规则不足与完善方案", 12000);
  if (/[\r\n]/.test(title)) throw new Error("标题必须为单行");
  if (!Array.isArray(value.evidence) || !value.evidence.length || value.evidence.length > 30) throw new Error("至少提供一条脱敏依据");
  const evidence = value.evidence.map((item) => {
    if (!record(item)) throw new Error("依据格式无效");
    const sourceLabel = bounded(item.sourceLabel, "依据来源", 200), summary = bounded(item.summary, "依据内容", 6000);
    if (item.url !== undefined && (typeof item.url !== "string" || !/^https:\/\//.test(item.url))) throw new Error("依据链接必须使用 HTTPS");
    return { sourceLabel, summary, ...(typeof item.url === "string" ? { url: item.url } : {}) };
  });
  if (!Array.isArray(value.changes) || !value.changes.length || value.changes.length > 50) throw new Error("改进包必须包含 1–50 个实际修改");
  const changes = value.changes.map((item): ImprovementChange => {
    if (!record(item)) throw new Error("修改格式无效");
    const proposal = { ...item, schemaVersion: 1, id: "validation", channel: "session-capture", status: "pending", title, evidence, fingerprint: "0".repeat(64), createdAt: "", updatedAt: "" };
    assertEvolutionProposal(proposal);
    for (const key of ["beforeSnippet", "afterSnippet"] as const) if (item[key] !== undefined && (typeof item[key] !== "string" || item[key].length > 60000 || item[key].includes("\0"))) throw new Error("修改片段无效或过长");
    if (proposal.operation !== "add-item" && !proposal.beforeSnippet?.trim()) throw new Error("替换或删除必须提供原始片段");
    if (proposal.operation !== "deprecate-item" && !proposal.afterSnippet?.trim()) throw new Error("新增或替换必须提供修改后的片段");
    if (item.targetBaseDigest !== undefined && (typeof item.targetBaseDigest !== "string" || !/^sha256:[a-f0-9]{64}$/.test(item.targetBaseDigest))) throw new Error("基线摘要无效");
    const sensitive = detectSensitiveContent({ ...proposal, summary: problem });
    if (sensitive.length) throw new Error(sensitive.join("；"));
    return { targetPath: assertSafeEvolutionTargetPath(proposal.targetPath, proposal.targetKind), targetKind: proposal.targetKind, operation: proposal.operation, anchorHeading: proposal.anchorHeading,
      ...(proposal.beforeSnippet !== undefined ? { beforeSnippet: proposal.beforeSnippet } : {}), ...(proposal.afterSnippet !== undefined ? { afterSnippet: proposal.afterSnippet } : {}),
      ...(proposal.targetBaseDigest ? { targetBaseDigest: proposal.targetBaseDigest } : {}) };
  });
  const sensitive = detectSensitiveContent({ afterSnippet: JSON.stringify({ title, problem, evidence }) });
  if (sensitive.length) throw new Error(sensitive.join("；"));
  return { title, problem, evidence, changes };
}
export function improvementFingerprint(input: ImprovementInput): string { return createHash("sha256").update(JSON.stringify(input)).digest("hex"); }
export function assertImprovementId(id: string): void { if (!/^imp-[a-f0-9]{24}$/.test(id)) throw new Error("改进包标识无效"); }

/** 与旧单条提案隔离；CLI 和桌面共享收件箱。短事务锁防止重复捕获和状态竞争。 */
export class ImprovementStore {
  readonly directory: string;
  constructor(private readonly root: string) { this.directory = path.join(root, "improvements"); }
  private async init(): Promise<void> { await assertAssetDirectory(this.directory); await mkdir(this.directory, { recursive: true }); }
  private async locked<T>(action: () => Promise<T>): Promise<T> {
    await this.init(); const lock = path.join(this.directory, ".write-lock");
    const acquire = () => open(lock, "wx", 0o600);
    const handle = await acquire().catch(async (error: NodeJS.ErrnoException) => {
      if (error.code === "EEXIST") {
        const info = await lstat(lock);
        if (info.isFile() && !info.isSymbolicLink()) {
          const owner = Number(await readFile(lock, "utf8"));
          if (Number.isSafeInteger(owner) && owner > 0) {
            try { process.kill(owner, 0); }
            catch (problem) { if ((problem as NodeJS.ErrnoException).code === "ESRCH") { await rm(lock); return acquire(); } }
          }
        }
      }
      throw new Error("收件箱正在写入，请稍后重试");
    });
    await handle.writeFile(String(process.pid));
    try { return await action(); } finally { await handle.close(); await rm(lock, { force: true }); }
  }
  async list(): Promise<Improvement[]> {
    await this.init(); const items: Improvement[] = [];
    for (const file of await readdir(this.directory)) if (/^imp-[a-f0-9]{24}\.json$/.test(file)) items.push(await this.get(file.slice(0, -5)));
    return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  async get(id: string): Promise<Improvement> {
    assertImprovementId(id); await this.init(); const file = path.join(this.directory, `${id}.json`);
    const info = await lstat(file); if (!info.isFile() || info.isSymbolicLink() || info.size > 8 * MAX_BYTES) throw new Error("改进包记录无效");
    const value: unknown = JSON.parse(await readFile(file, "utf8"));
    if (!record(value) || value.id !== id || value.schemaVersion !== 1 || typeof value.status !== "string" || !["draft", "queued", "preparing", "reviewing", "checking", "needs-input", "ready", "merged", "closed"].includes(value.status)) throw new Error("改进包记录损坏");
    const input = parseImprovementInput({ title: value.title, problem: value.problem, evidence: value.evidence, changes: value.changes }); // 不将生成的差异报告计入捕获输入大小。
    if (value.fingerprint !== improvementFingerprint(input) || id !== `imp-${String(value.fingerprint).slice(0, 24)}`) throw new Error("改进包内容与指纹不符，请检查记录");
    return value as unknown as Improvement;
  }
  private async write(item: Improvement): Promise<Improvement> {
    const file = path.join(this.directory, `${item.id}.json`), temp = `${file}.${randomUUID()}.tmp`;
    try { await writeFile(temp, `${JSON.stringify(item, null, 2)}\n`, { flag: "wx", mode: 0o600 }); await rename(temp, file); }
    finally { await rm(temp, { force: true }); }
    return item;
  }
  async capture(raw: unknown, queue = false): Promise<{ item: Improvement; duplicate: boolean }> {
    const input = parseImprovementInput(raw), fingerprint = improvementFingerprint(input), id = `imp-${fingerprint.slice(0, 24)}`;
    return this.locked(async () => {
      const old = await this.get(id).catch((error: NodeJS.ErrnoException) => { if (error.code === "ENOENT") return undefined; throw error; });
      if (old) return { item: old, duplicate: true }; // 重复捕获不重新触发远端操作。
      const now = new Date().toISOString();
      return { item: await this.write({ ...input, schemaVersion: 1, id, fingerprint, createdAt: now, updatedAt: now, status: queue ? "queued" : "draft" }), duplicate: false };
    });
  }
  async update(id: string, patch: Partial<Omit<Improvement, keyof ImprovementInput | "id" | "fingerprint" | "schemaVersion" | "createdAt">>, expectedUpdatedAt?: string): Promise<Improvement> {
    return this.locked(async () => {
      const item = await this.get(id);
      if (expectedUpdatedAt && item.updatedAt !== expectedUpdatedAt) throw new Error("改进包已变化，请刷新");
      return this.write({ ...item, ...patch, updatedAt: new Date().toISOString() });
    });
  }
  async importFile(file: string): Promise<{ item: Improvement; duplicate: boolean }> {
    const info = await lstat(file); if (!info.isFile() || info.isSymbolicLink() || info.size > MAX_BYTES) throw new Error("请选择不超过 1 MiB 的改进包 JSON 文件");
    return this.capture(JSON.parse(await readFile(file, "utf8")));
  }
}
