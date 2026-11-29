import { execFile } from "node:child_process";
import { lstat, readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { parse as parseYaml } from "yaml";
import { ImprovementStore, assertAssetDirectory, assertImprovementId, assetDigest, detectSensitiveContent, validateEvolutionTargetFile, type Improvement, type ImprovementCheck, type ImprovementFile } from "../../core/src/index.ts";
import { ImprovementLibrary } from "./improvement-library.ts";
import { CodexReviewRunner, type ReviewRunner } from "./evolution-reviewer.ts";
import { validatePlugins } from "../../../scripts/lib/validate-plugins.mjs";
import { checkImprovementPublication } from "./improvement-publication.ts";

const exec = promisify(execFile);
const activeStatuses = new Set(["preparing", "reviewing", "checking"]);
const fingerprint = (files: ImprovementFile[]): string => assetDigest(JSON.stringify(files));
async function validateCoverage(item: Improvement, report: NonNullable<Improvement["review"]>, files: ImprovementFile[]): Promise<void> {
  if (!item.workspace) throw new Error("缺少工作副本");
  for (const coverage of report.coverage) for (const relative of coverage.paths) {
    if (files.some((f) => f.path === relative && f.before && !f.after)) continue;
    const file = path.join(item.workspace, relative); await assertAssetDirectory(path.dirname(file));
    const info = await lstat(file); if (!info.isFile() || info.isSymbolicLink()) throw new Error(`审核覆盖路径无效：${relative}`);
  }
}
export type ContentChecker = (item: Improvement, files: ImprovementFile[], generate: boolean, signal: AbortSignal) => Promise<ImprovementCheck[]>;

/** 只运行上游基线自带且未被 AI 修改的无依赖生成器/校验器，不执行提案提交的代码。 */
export const checkImprovementContent: ContentChecker = async (item, files, generate, signal) => {
  if (!item.workspace || !item.baseCommit) throw new Error("缺少工作副本");
  const root = item.workspace, checks: ImprovementCheck[] = [];
  const script = async (name: string, args: string[]): Promise<void> => {
    const file = path.join(root, "scripts", name); await assertAssetDirectory(path.dirname(file));
    const info = await lstat(file); if (!info.isFile() || info.isSymbolicLink()) throw new Error(`校验脚本无效：${name}`);
    const { stdout: original } = await exec("git", ["-C", root, "show", `HEAD:scripts/${name}`], { maxBuffer: 1024 * 1024, signal });
    if (assetDigest(await readFile(file, "utf8")) !== assetDigest(original)) throw new Error(`校验脚本已被改动：${name}`);
    await exec(process.execPath, [file, ...args], { cwd: root, env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, timeout: 60000, maxBuffer: 1024 * 1024, signal });
  };
  const check = async (name: string, action: () => Promise<void>): Promise<void> => {
    signal.throwIfAborted();
    try { await action(); checks.push({ name, passed: true, detail: "通过" }); }
    catch (error) { if (signal.aborted) throw error; checks.push({ name, passed: false, detail: error instanceof Error && !/Command failed:/.test(error.message) ? error.message.slice(0, 800) : "检查失败，请核对规则清单、依赖或内容来源索引" }); }
  };
  await check("来源清单", async () => { if (generate) await script("generate-provenance-inventory.mjs", ["--write"]); await script("generate-provenance-inventory.mjs", ["--check"]); });
  await check("规则清单、依赖与链接", () => script("validate-rulepacks.mjs", []));
  await check("修改文件与相对引用", async () => {
    for (const file of files) {
      if (!file.after) continue;
      if (file.path.endsWith(".json")) JSON.parse(file.after);
      else if (file.path.endsWith(".yaml")) parseYaml(file.after);
      else if (file.path.endsWith(".md")) {
        const result = await validateEvolutionTargetFile({ sourceRoot: root, targetPath: file.path, targetFilePath: path.join(root, file.path), targetKind: file.path.endsWith("/SKILL.md") ? "skill" : "rule" });
        if (!result.valid) throw new Error(`${file.path}：${result.errors.join("；")}`);
      }
    }
  });
  await check("插件与 Skill 交付", async () => {
    const result = await validatePlugins(root);
    if (result.errors.length) throw new Error(result.errors.slice(0, 8).join("；"));
  });
  return checks;
};

export class ImprovementOperations {
  readonly store: ImprovementStore;
  private active?: { id: string; controller: AbortController; task: Promise<void> };
  private starting = false;
  private closed = false;
  constructor(root: string, private readonly library: ImprovementLibrary, private readonly runner: ReviewRunner = new CodexReviewRunner(), private readonly checker: ContentChecker = checkImprovementContent, private readonly changed: () => void = () => {}, private readonly canStart: () => boolean = () => true, private readonly publicationCheck = checkImprovementPublication) { this.store = new ImprovementStore(root); }
  get running(): boolean { return this.starting || !!this.active; }
  inspectReviewer() { return this.runner.inspect(); }
  async initialize(): Promise<void> {
    for (const item of await this.store.list()) if (activeStatuses.has(item.status)) await this.store.update(item.id, { status: "needs-input", phase: "上次任务已中断", error: "客户端退出或审核中断，已保留副本和 PR。请检查后重试。" });
  }
  async list() { return this.store.list(); }
  async importFile(file: string) { const result = await this.store.importFile(file); this.changed(); return result; }
  async start(id: string, options: { notes?: string; rebuild?: boolean } = {}): Promise<Improvement> {
    assertImprovementId(id); if (this.closed || this.running) throw new Error("已有 AI 审核任务进行中");
    if (!this.canStart()) throw new Error("正在安装应用更新，请稍后开始审核");
    if (options.notes !== undefined && (typeof options.notes !== "string" || options.notes.length > 6000 || detectSensitiveContent({ afterSnippet: options.notes }).length)) throw new Error("补充要求过长或包含未脱敏信息");
    if (options.rebuild !== undefined && typeof options.rebuild !== "boolean") throw new Error("重新整理参数无效");
    this.starting = true;
    try {
      const item = await this.store.get(id);
      if (!["draft", "queued", "needs-input"].includes(item.status)) throw new Error("当前状态不能启动审核");
      const controller = new AbortController();
      const started = await this.store.update(id, { status: "preparing", phase: "检查执行器与基线", error: undefined, checks: undefined, review: undefined, verification: undefined,
        ...(options.notes !== undefined ? { reviewNotes: options.notes.trim() } : {}), ...(options.rebuild ? { workspace: undefined, baseCommit: undefined, files: undefined } : {}) }, item.updatedAt);
      const task = Promise.resolve().then(() => this.execute(started, controller.signal));
      this.active = { id, controller, task };
      void task.finally(() => { this.active = undefined; this.changed(); });
      this.changed(); return started;
    } finally { this.starting = false; }
  }
  async drain(): Promise<void> {
    if (this.closed || this.running) return;
    const queued = (await this.store.list()).filter((i) => i.status === "queued").sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
    if (queued && this.canStart()) await this.start(queued.id);
  }
  async cancel(id: string): Promise<void> {
    assertImprovementId(id);
    if (this.active?.id !== id) throw new Error("该改进包没有运行中的审核");
    this.active.controller.abort(); await this.active.task;
  }
  stop(): void { this.closed = true; this.active?.controller.abort(); }
  async refresh(id: string): Promise<Improvement> {
    if (this.active?.id === id) throw new Error("审核仍在进行");
    const item = await this.store.get(id); if (!item.pr) return item;
    const pr = await this.library.refresh(item.pr);
    let status = item.status, error = item.error, phase = item.phase;
    if (pr.state === "MERGED") { status = "merged"; phase = "已合并"; error = undefined; }
    else if (pr.state === "CLOSED") { status = "closed"; phase = "已关闭"; }
    else if (pr.head !== item.pr.head) { status = "needs-input"; phase = "需要处理"; error = "PR 已由其他操作更新，需要重新审核；本地结论已失效"; }
    const publication = status === "merged" ? await this.publicationCheck({ ...item, pr }) : item.publication;
    const updated = await this.store.update(id, { pr: { ...pr, head: item.pr.head }, status, phase, error, publication }); // 不把未经审核的远端 head 设为可覆盖基线。
    this.changed(); return updated;
  }
  private async execute(initial: Improvement, signal: AbortSignal): Promise<void> {
    let item = initial;
    const update = async (patch: Parameters<ImprovementStore["update"]>[1]): Promise<void> => { item = await this.store.update(item.id, patch); this.changed(); };
    try {
      if (!(await this.runner.inspect()).available) throw new Error("Codex 审核工具不可用，请检测或修复后重试");
      signal.throwIfAborted();
      const workspace = await this.library.prepare(item); await update({ ...workspace, phase: "提交多文件初稿 PR" });
      let files = await this.library.files(workspace.workspace, workspace.baseCommit); await update({ files });
      signal.throwIfAborted();
      const pr = await this.library.publish(item, files, false); await update({ pr, status: "reviewing", phase: "AI 审核并补齐关联内容" });
      signal.throwIfAborted();
      const review = await this.runner.run(item, "synchronize", signal); await update({ review, status: "checking", phase: "执行内容检查" });
      files = await this.library.files(workspace.workspace, workspace.baseCommit);
      const checks = await this.checker(item, files, true, signal);
      files = await this.library.files(workspace.workspace, workspace.baseCommit); await update({ files, checks });
      if (checks.some((c) => !c.passed)) throw new Error("自动检查未通过，请查看报告；当前修订保留在隔离副本，PR 仍为初稿");
      await validateCoverage(item, review, files);
      if (!review.ready || review.issues.length) {
        signal.throwIfAborted();
        const pendingPR = await this.library.publish(item, files, false); await update({ pr: pendingPR });
        throw new Error("AI 审核发现阻断问题；已把安全检查通过的修订与报告更新到同一个 Draft PR，请补充要求后重试");
      }
      const checkedDigest = fingerprint(files);
      await update({ phase: "独立只读复核" });
      const verification = await this.runner.run(item, "verify", signal); await update({ verification });
      files = await this.library.files(workspace.workspace, workspace.baseCommit);
      if (fingerprint(files) !== checkedDigest) throw new Error("只读复核期间文件被修改，检查结果已失效");
      await validateCoverage(item, verification, files);
      if (!verification.ready || verification.issues.length) {
        signal.throwIfAborted();
        const pendingPR = await this.library.publish(item, files, false); await update({ pr: pendingPR });
        throw new Error("独立复核发现阻断问题；修订与报告已更新到同一个 Draft PR，请查看报告");
      }
      signal.throwIfAborted(); await update({ phase: "更新同一个 PR" });
      const finalPR = await this.library.publish(item, files, true);
      await update({ pr: finalPR, files, status: "ready", phase: "等待你审阅与合并", error: undefined });
    } catch (error) {
      const message = signal.aborted ? "审核已取消，副本和 PR 已保留，可检查后重试" : error instanceof Error ? error.message : "审核失败，请检查后重试";
      await update({ status: "needs-input", phase: "需要处理", error: message }).catch(() => {});
    }
  }
}
