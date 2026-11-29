import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { lstat, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { assetDigest, assertAssetDirectory, type EvolutionPreview, type EvolutionTargetSource } from "../../core/src/index.ts";
import { REPOSITORY } from "./operations.ts";

const exec = promisify(execFile);
export type LibraryCommand = (command: string, args: string[], raw?: boolean) => Promise<string>;
export const runLibraryCommand: LibraryCommand = async (bin, args, raw = false) => {
  try {
    const { stdout } = await exec(bin, args, { timeout: 60000, maxBuffer: 4 * 1024 * 1024,
      env: { ...process.env, PATH: `${process.env.PATH ?? ""}:/opt/homebrew/bin:/usr/local/bin`, GH_HOST: "github.com", GH_PROMPT_DISABLED: "1", GIT_TERMINAL_PROMPT: "0" } });
    return raw ? stdout : stdout.trim();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw new Error(`未找到 ${bin}，请安装 Git 和 GitHub CLI；提交前运行 gh auth login`);
    // CLI 错误可能带认证或本机信息，不将原始 stdout/stderr 传回渲染进程。
    throw new Error(`${bin} 操作失败或超时。请检查网络与 GitHub CLI 登录；提案已保留，可重试查询结果或导出补丁。`);
  }
};

export interface ContributionResult { url: string; number: number; state: string; branch: string }
interface Baseline { root: string; commit: string }

/** 唯一上游的内部审阅副本。与业务项目、用户克隆仓库及项目安装源隔离。 */
export class RuleLibrary {
  private baseline?: Baseline;
  private loading?: Promise<Baseline>;
  private submitting = false;
  private readonly roots = new Map<string, string>();
  constructor(private readonly stateRoot: string, private readonly run: LibraryCommand = runLibraryCommand) {}

  private async save(file: string, data: unknown): Promise<void> {
    await assertAssetDirectory(path.dirname(file));
    await mkdir(path.dirname(file), { recursive: true });
    try { const info = await lstat(file); if (info.isSymbolicLink() || !info.isFile()) throw new Error("规则库记录路径无效"); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
    const temp = `${file}.${randomUUID()}.tmp`;
    try { await writeFile(temp, JSON.stringify(data), { flag: "wx", mode: 0o600 }); await rename(temp, file); }
    finally { await rm(temp, { force: true }); }
  }

  private async loadBaseline(refresh: boolean): Promise<Baseline> {
    if (this.baseline && !refresh) return this.baseline;
    await assertAssetDirectory(this.stateRoot); await mkdir(this.stateRoot, { recursive: true });
    const root = path.join(this.stateRoot, `baseline-${randomUUID()}`);
    try {
      await this.run("git", ["clone", "--depth", "1", "--single-branch", "--branch", "main", "--", `https://github.com/${REPOSITORY}.git`, root]);
      const commit = await this.run("git", ["-C", root, "rev-parse", "HEAD"]);
      if (!/^[a-f0-9]{40}$/.test(commit)) throw new Error("规则库基线校验失败");
      const result = { root, commit };
      this.roots.set(root, commit); this.baseline = result;
      await this.save(path.join(this.stateRoot, "baseline.json"), result);
      return result;
    } catch (problem) {
      await rm(root, { recursive: true, force: true });
      // 离线只读取此前已校验、仍未改动的内部副本；提交时另查远端 main，不把缓存当成最新。
      const previous = this.baseline ?? await readFile(path.join(this.stateRoot, "baseline.json"), "utf8").then(JSON.parse).catch(() => undefined);
      if (previous && typeof previous.root === "string" && path.dirname(previous.root) === this.stateRoot && /^[a-f0-9]{40}$/.test(previous.commit)) {
        await assertAssetDirectory(previous.root);
        const head = await this.run("git", ["-C", previous.root, "rev-parse", "HEAD"]);
        const changed = await this.run("git", ["-C", previous.root, "status", "--porcelain"]);
        if (head === previous.commit && !changed) { this.baseline = previous; this.roots.set(previous.root, head); return previous; }
      }
      throw problem;
    }
  }

  async target(refresh = false): Promise<EvolutionTargetSource> {
    if (!this.loading) this.loading = this.loadBaseline(refresh).finally(() => { this.loading = undefined; });
    const baseline = await this.loading;
    return { id: "zhishu-library", name: `智枢规则库 · 基线 ${baseline.commit.slice(0, 7)}`, root: baseline.root, readonly: false };
  }

  async findContribution(proposalId: string): Promise<ContributionResult | undefined> {
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(proposalId)) return undefined;
    await assertAssetDirectory(this.stateRoot);
    const names = await readdir(this.stateRoot).catch(() => []);
    const found: Array<ContributionResult & { checkedAt: string }> = [];
    for (const name of names.filter((name) => name.startsWith(`contribution-${proposalId}-`) && name.endsWith(".json"))) {
      const file = path.join(this.stateRoot, name);
      const stat = await lstat(file);
      if (!stat.isFile() || stat.isSymbolicLink()) continue;
      const data = JSON.parse(await readFile(file, "utf8"));
      if (/^https:\/\/github\.com\/yadan177\/ZhiShu\/pull\/\d+$/.test(data.url) && Number.isSafeInteger(data.number) && typeof data.checkedAt === "string") found.push(data);
    }
    return found.sort((a, b) => b.checkedAt.localeCompare(a.checkedAt))[0];
  }

  async submit(preview: EvolutionPreview): Promise<ContributionResult> {
    if (this.submitting) throw new Error("贡献正在提交，请稍候");
    this.submitting = true;
    try {
      const root = preview.targetSource.root;
      const commit = root ? this.roots.get(root) : undefined;
      if (!root || !commit || preview.conflicts.length || preview.beforeContent === preview.afterContent) throw new Error("请先重新检测并审阅有效差异");
      if (assetDigest(await readFile(preview.targetFilePath, "utf8")) !== preview.beforeDigest || assetDigest(preview.afterContent) !== preview.afterDigest) throw new Error("审阅基线已变化，请重新检测");
      if (!/^(rulepacks\/.*\.md|plugins\/[^/]+\/skills\/[^/]+\/SKILL\.md)$/.test(preview.targetPath) || preview.targetPath.split("/").some((part) => part === "..")) throw new Error("贡献目标路径无效");
      const branch = `zhishu/evolve-${preview.proposalId}-${preview.afterDigest.replace(/^sha256:/, "").slice(0, 10)}`;
      if (!/^[a-zA-Z0-9/_-]{1,160}$/.test(branch)) throw new Error("贡献标识无效");
      await this.run("gh", ["auth", "status", "--hostname", "github.com"]);
      const login = await this.run("gh", ["api", "user", "--jq", ".login"]);
      if (!/^[A-Za-z0-9-]{1,39}$/.test(login)) throw new Error("GitHub 用户标识无效");
      const writable = await this.run("gh", ["api", `repos/${REPOSITORY}`, "--jq", ".permissions.push"]);
      const head = `${writable === "true" ? REPOSITORY.split("/")[0] : login}:${branch}`;
      const findPr = async (): Promise<ContributionResult | undefined> => {
        const prs = JSON.parse(await this.run("gh", ["pr", "list", "--repo", REPOSITORY, "--head", head, "--state", "all", "--json", "url,number,state", "--limit", "1"]));
        const pr = prs[0];
        if (!pr) return undefined;
        if (!/^https:\/\/github\.com\/yadan177\/ZhiShu\/pull\/\d+$/.test(pr.url) || !Number.isSafeInteger(pr.number)) throw new Error("PR 查询结果无效");
        return { ...pr, branch };
      };
      // 每次重试先查远端；即便上一轮创建 PR 后响应丢失，也不重复创建。
      const receipt = path.join(this.stateRoot, `contribution-${preview.proposalId}-${preview.afterDigest.replace(/^sha256:/, "").slice(0, 10)}.json`);
      const record = async (result: ContributionResult) => { await this.save(receipt, { ...result, checkedAt: new Date().toISOString() }); return result; };
      const existing = await findPr();
      if (existing) return record(existing);
      const latest = await this.run("git", ["ls-remote", `https://github.com/${REPOSITORY}.git`, "refs/heads/main"]);
      if (latest.split(/\s/)[0] !== commit) throw new Error("main 基线已更新，请重新检测并再次审阅差异");
      let destination = REPOSITORY;
      if (writable !== "true") {
        await this.run("gh", ["repo", "fork", REPOSITORY, "--clone=false", "--remote=false"]);
        destination = `${login}/ZhiShu`;
        const parent = await this.run("gh", ["api", `repos/${destination}`, "--jq", ".parent.full_name"]);
        if (parent !== REPOSITORY) throw new Error("贡献仓库不是智枢上游的 Fork");
      }
      const input = path.join(this.stateRoot, `request-${randomUUID()}.json`);
      const post = async (endpoint: string, value: unknown) => {
        await writeFile(input, JSON.stringify(value), { mode: 0o600 });
        return JSON.parse(await this.run("gh", ["api", endpoint, "--method", "POST", "--input", input]));
      };
      try {
        await this.save(receipt, { proposalId: preview.proposalId, branch, base: commit, target: preview.targetPath, afterDigest: preview.afterDigest, state: "submitting" });
        const baseTree = await this.run("git", ["-C", root, "rev-parse", "HEAD^{tree}"]);
        if (!/^[a-f0-9]{40}$/.test(baseTree)) throw new Error("基线 tree 校验失败");
        const tree = await post(`repos/${destination}/git/trees`, { base_tree: baseTree, tree: [{ path: preview.targetPath, mode: "100644", type: "blob", content: preview.afterContent }] });
        if (!/^[a-f0-9]{40}$/.test(tree.sha)) throw new Error("GitHub tree 返回值无效");
        const created = await post(`repos/${destination}/git/commits`, { message: `规则沉淀：${preview.title}`, tree: tree.sha, parents: [commit] });
        if (!/^[a-f0-9]{40}$/.test(created.sha)) throw new Error("GitHub commit 返回值无效");
        // 分支可能在超时前已经创建；查明存在时不覆盖、不强推。
        let remote: string | undefined;
        try { remote = await this.run("gh", ["api", `repos/${destination}/git/ref/heads/${branch}`, "--jq", ".object.sha"]); } catch { /* POST refs 会在分支已存在时拒绝写入。 */ }
        if (!remote) await post(`repos/${destination}/git/refs`, { ref: `refs/heads/${branch}`, sha: created.sha });
        else {
          if (!/^[a-f0-9]{40}$/.test(remote)) throw new Error("贡献分支引用无效");
          const previous = JSON.parse(await this.run("gh", ["api", `repos/${destination}/git/commits/${remote}`]));
          if (previous.tree?.sha !== tree.sha || previous.parents?.length !== 1 || previous.parents[0].sha !== commit) throw new Error("同名贡献分支包含不同修改，请保留草稿后检查 GitHub 分支");
        }
        const body = path.join(this.stateRoot, `pr-body-${randomUUID()}.md`);
        try {
          await writeFile(body, `规则进化收件箱提案 ${preview.proposalId}\n\n目标：\`${preview.targetPath}\`\n基线：${commit}\n\n${preview.title}\n\n本 PR 为可审查增量，仍需维护者审核相关规则、Skill、索引与文档的一致性后决定是否合并。项目安装版本不会随 PR 自动变化。\n`, { mode: 0o600 });
          await this.run("gh", ["pr", "create", "--repo", REPOSITORY, "--base", "main", "--head", head, `--title=规则沉淀：${preview.title}`, "--body-file", body]);
        } finally { await rm(body, { force: true }); }
        const result = await findPr();
        if (!result) throw new Error("PR 提交结果尚未确认，请重试查询；提案已保留");
        return record(result);
      } finally { await rm(input, { force: true }); }
    } finally { this.submitting = false; }
  }
}
