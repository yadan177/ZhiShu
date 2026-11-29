import { createHash, randomUUID } from "node:crypto";
import { lstat, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { assetDigest, assertAssetDirectory, assertImprovementId, computeAtomicDeltaPatch, detectSensitiveContent, type Improvement, type ImprovementFile, type ImprovementPR } from "../../core/src/index.ts";
import { REPOSITORY } from "./operations.ts";
import { RuleLibrary, runLibraryCommand, type LibraryCommand } from "./rule-library.ts";

const sha = (value: string): boolean => /^[a-f0-9]{40}$/.test(value);
export function assertReviewPath(file: string): void {
  if (file.length > 500 || /[\\:\0\r\n]/.test(file) || file.split("/").some((p) => !p || p === "." || p === ".." || p.startsWith("."))) throw new Error("审核修改路径无效");
  if (!/^(?:rulepacks\/.+\.(?:md|json)|plugins\/[^/]+\/(?:README\.md|plugin\.json|skills\/[^/]+\/(?:[^/]+\.md|agents\/openai\.yaml|references\/.+\.md|assets\/icon\.svg))|项目文档\/.+\.md|workflows\/.+\.md|README\.md|CHANGELOG\.md)$/.test(file)) throw new Error(`审核修改超出共享内容范围：${file}`);
}
export function assertImprovementPR(pr: ImprovementPR): void {
  if (!/^https:\/\/github\.com\/yadan177\/ZhiShu\/pull\/[1-9]\d*$/.test(pr.url) || !Number.isSafeInteger(pr.number) || !/^zhishu\/improvement-imp-[a-f0-9]{24}$/.test(pr.branch) || !/^[A-Za-z0-9-]{1,39}\/ZhiShu$/.test(pr.destination) || !sha(pr.head)) throw new Error("PR 关联记录无效");
}

const clipped = (text: string, limit: number): string => text.length <= limit ? text : `${text.slice(0, limit - 50)}\n…（已缩略；完整材料见客户端及本 PR 文件差异。）`;
const fenced = (text: string): string => {
  const value = clipped(text, 800);
  const fence = "`".repeat(Math.max(3, ...[...value.matchAll(/`+/g)].map((match) => match[0].length + 1)));
  return `${fence}text\n${value}\n${fence}`;
};
const htmlText = (text: string): string => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** PR 首屏说明规则的不足和完善依据；片段来自最终文件，不复述可能已被审核改写的初稿。 */
export function renderImprovementPRBody(item: Improvement, files: ImprovementFile[], ready: boolean): string {
  const byPath = new Map(files.map((file) => [file.path, file]));
  const ordered = [...new Set([...item.changes.map((change) => change.targetPath), ...byPath.keys()])]
    .map((file) => byPath.get(file)).filter((file): file is ImprovementFile => !!file);
  const previews = ordered.slice(0, 8).map((file) => {
    const before = file.before.split(/\r?\n/), after = file.after.split(/\r?\n/);
    let start = 0, beforeEnd = before.length, afterEnd = after.length;
    while (start < beforeEnd && start < afterEnd && before[start] === after[start]) start++;
    while (beforeEnd > start && afterEnd > start && before[beforeEnd - 1] === after[afterEnd - 1]) { beforeEnd--; afterEnd--; }
    const oldText = file.before ? before.slice(Math.max(0, start - 1), Math.min(before.length, beforeEnd + 1)).join("\n") : "（新增文件，无原文）";
    const newText = file.after ? after.slice(Math.max(0, start - 1), Math.min(after.length, afterEnd + 1)).join("\n") : "（删除文件）";
    return `<details>\n<summary>${htmlText(clipped(file.path, 180))}</summary>\n\n修改前：\n${fenced(oldText)}\n\n修改后：\n${fenced(newText)}\n\n</details>`;
  }).join("\n\n");
  const labels = { rules: "规则正文", skills: "Skill 执行步骤", indexes: "入口与索引", docs: "说明文档" };
  const reports = ([["AI 关联审核", item.review], ["独立复核", item.verification]] as const).filter((entry) => entry[1]).map(([name, report]) => {
    if (!report) return "";
    const coverage = report.coverage.map((entry) => `- ${labels[entry.area]}：${clipped(entry.reason, 400)}\n  路径：${entry.paths.slice(0, 3).map((file) => clipped(file, 150)).join("、")}${entry.paths.length > 3 ? `；另 ${entry.paths.length - 3} 条路径见客户端报告` : ""}`).join("\n");
    // 各部分分别限长，不能让路径清单挤掉阻断问题或某一类关联结论。
    const detail = `${clipped(report.summary, 600)}\n\n未解决问题\n${report.issues.length ? clipped(report.issues.map((issue) => `- ${issue}`).join("\n"), 1600) : "无"}\n\n会话记录的待确认项\n${clipped(report.risks?.map((risk) => `- ${risk}`).join("\n") || "无额外事项", 800)}\n\n关联核对\n${coverage}`;
    return `<details>\n<summary>${name}：${report.ready ? "建议通过" : "需要处理"}</summary>\n\n以下为会话阶段性报告，PR 与自动检查状态以主进程记录和 GitHub 检查页为准。\n\n${detail}\n\n</details>`;
  }).join("\n\n");
  const evidence = item.evidence.map((entry) => `- **${entry.sourceLabel}**：${entry.summary}${entry.url ? `（${entry.url}）` : ""}`).join("\n");
  return `<!-- zhishu-improvement:${item.id} -->
## 现有规则的不足与完善方案
${clipped(item.problem, 6000)}

## 完善依据
${clipped(evidence, 8000)}

## 具体修改
最终修改 **${files.length} 个文件**。以下展示 ${Math.min(ordered.length, 8)} 个文件的最终差异片段；完整修改见本 PR 的「更改 / Files changed」页。

${previews}

<details>
<summary>修改文件索引</summary>

${clipped(files.map((file) => `- \`${file.path}\``).join("\n"), 5000)}

</details>

## 关联检查结论
${reports || "独立 AI 审核尚未完成。"}

## 自动检查
${item.checks?.map((check) => `- ${check.passed ? "通过" : "失败"} ${check.name}：${clipped(check.detail, 800)}`).join("\n") ?? "待检查"}

${ready ? "本地主进程检查已完成，等待维护者结合 GitHub 检查页审阅。" : "初稿或补充材料待处理，请勿直接合并。"}
基线：${item.baseCommit}
最终人工合并；正式发布后，项目和工具另行审阅更新。
`;
}

/** GitHub 只在本进程调用；审核模型无法获得 gh 权限。所有轮次使用一个确定分支和 PR。 */
export class ImprovementLibrary {
  constructor(private readonly root: string, private readonly library: Pick<RuleLibrary, "target">, private readonly run: LibraryCommand = runLibraryCommand) {}
  private git(workspace: string, args: string[], raw = false): Promise<string> { return this.run("git", ["-c", "core.hooksPath=/dev/null", "-c", "core.quotePath=false", "-C", workspace, ...args], raw); }
  async prepare(item: Improvement): Promise<{ workspace: string; baseCommit: string }> {
    assertImprovementId(item.id); await assertAssetDirectory(this.root); await mkdir(this.root, { recursive: true });
    if (item.workspace || item.baseCommit) {
      if (!item.workspace || !item.baseCommit || path.dirname(item.workspace) !== this.root || !sha(item.baseCommit)) throw new Error("隔离工作副本记录无效");
      await assertAssetDirectory(item.workspace);
      if (await this.git(item.workspace, ["rev-parse", "HEAD"]) !== item.baseCommit) throw new Error("隔离副本的基线已被修改，需要人工检查");
      return { workspace: item.workspace, baseCommit: item.baseCommit };
    }
    const target = await this.library.target(true); if (!target.root) throw new Error("无法获取智枢 main 基线");
    const baseCommit = await this.git(target.root, ["rev-parse", "HEAD"]);
    if (!sha(baseCommit) || await this.git(target.root, ["status", "--porcelain"])) throw new Error("规则库内部基线不干净");
    const workspace = path.join(this.root, `${item.id}-${randomUUID()}`);
    await this.run("git", ["-c", "core.hooksPath=/dev/null", "clone", "--no-hardlinks", "--", target.root, workspace]);
    try {
      // 两个独立会话均不得从项目配置启动额外 MCP、hooks 或插件。
      const config = await lstat(path.join(workspace, ".codex", "config.toml")).catch(() => undefined);
      if (config) throw new Error("上游包含项目级 Codex 配置，需先核对审核隔离边界");
      const original = new Map<string, string>(), edited = new Map<string, string>();
      for (const change of item.changes) {
        assertReviewPath(change.targetPath);
        const file = path.join(workspace, change.targetPath); await assertAssetDirectory(path.dirname(file));
        const info = await lstat(file); if (!info.isFile() || info.isSymbolicLink()) throw new Error("改进目标必须是普通文件");
        const before = original.get(change.targetPath) ?? await readFile(file, "utf8"); original.set(change.targetPath, before);
        if (change.targetBaseDigest && assetDigest(before) !== change.targetBaseDigest) throw new Error(`目标基线已变化：${change.targetPath}`);
        const result = computeAtomicDeltaPatch(edited.get(change.targetPath) ?? before, change);
        if (!result.applied || result.conflicts.length || result.overBudget) throw new Error(`${change.targetPath}：${result.conflicts.join("；") || "修改无效或超过行数预算"}`);
        edited.set(change.targetPath, result.afterContent);
      }
      for (const [file, content] of edited) await writeFile(path.join(workspace, file), content);
      return { workspace, baseCommit };
    } catch (error) { await rm(workspace, { recursive: true, force: true }); throw error; }
  }
  async files(workspace: string, baseCommit: string): Promise<ImprovementFile[]> {
    if (path.dirname(workspace) !== this.root || !sha(baseCommit)) throw new Error("工作副本无效");
    await assertAssetDirectory(workspace);
    if (await lstat(path.join(workspace, ".codex", "config.toml")).catch(() => undefined)) throw new Error("审核副本不允许新增项目级 Codex 配置");
    if (await this.git(workspace, ["rev-parse", "HEAD"]) !== baseCommit) throw new Error("审核不得修改 Git 基线");
    const changed = await this.git(workspace, ["diff", "--name-only", "-z", "HEAD"]);
    const added = await this.git(workspace, ["ls-files", "--others", "--exclude-standard", "-z"]);
    const tracked = new Set((await this.git(workspace, ["ls-files", "-z"])).split("\0").filter(Boolean));
    const paths = [...new Set(`${changed}\0${added}`.split("\0").filter(Boolean))].sort();
    if (!paths.length || paths.length > 100) throw new Error("改进包无有效差异或超过 100 个文件");
    const knownIcons = new Set<string>();
    if (paths.some((file) => file.endsWith(".svg"))) {
      const entries = (await this.git(workspace, ["ls-tree", "-r", "-z", "HEAD", "--", "plugins"])).split("\0");
      for (const entry of entries) { const match = /^100644 blob ([a-f0-9]{40})\tplugins\/[^/]+\/skills\/[^/]+\/assets\/icon\.svg$/.exec(entry); if (match) knownIcons.add(match[1]!); }
    }
    const files: ImprovementFile[] = []; let bytes = 0;
    for (const relative of paths) {
      assertReviewPath(relative); const file = path.join(workspace, relative);
      await assertAssetDirectory(path.dirname(file));
      const info = await lstat(file).catch((error: NodeJS.ErrnoException) => { if (error.code === "ENOENT") return undefined; throw error; });
      if (info && (!info.isFile() || info.isSymbolicLink() || info.size > 512 * 1024 || (info.mode & 0o111))) throw new Error(`审核文件类型、权限或大小无效：${relative}`);
      // 不支持可执行文件、符号链接及特殊 Git mode，避免以文本树静默改变文件权限。
      const stage = tracked.has(relative) ? await this.git(workspace, ["ls-files", "--stage", "--", relative]) : "";
      if (stage && !stage.startsWith("100644 ")) throw new Error(`不支持的文件权限：${relative}`);
      const before = tracked.has(relative) ? await this.git(workspace, ["show", `HEAD:${relative}`], true) : "";
      const after = info ? await readFile(file, "utf8") : "";
      if (info && !after.trim()) throw new Error(`审核不得写入空文件：${relative}`);
      if (relative.endsWith(".svg") && after && !knownIcons.has(createHash("sha1").update(`blob ${Buffer.byteLength(after)}\0`).update(after).digest("hex"))) throw new Error("新 Skill 图标只能原样复用基线中已存在的图标");
      bytes += Buffer.byteLength(after) + Buffer.byteLength(before); if (bytes > 3 * 1024 * 1024) throw new Error("改进包总差异过大");
      const secrets = detectSensitiveContent({ afterSnippet: after }); if (secrets.length) throw new Error(`${relative}：${secrets.join("；")}`);
      files.push({ path: relative, before, after });
    }
    return files;
  }
  async refresh(pr: ImprovementPR): Promise<ImprovementPR> {
    assertImprovementPR(pr);
    const data = JSON.parse(await this.run("gh", ["pr", "view", String(pr.number), "--repo", REPOSITORY, "--json", "url,state,headRefOid,headRefName,mergeCommit"]));
    if (data.url !== pr.url || data.headRefName !== pr.branch || !sha(data.headRefOid)) throw new Error("PR 查询结果不匹配");
    if (data.state === "MERGED" && !sha(data.mergeCommit?.oid)) throw new Error("已合并 PR 缺少合并提交记录");
    return { ...pr, head: data.headRefOid, state: data.state, ...(data.mergeCommit?.oid ? { mergeCommit: data.mergeCommit.oid } : {}) };
  }
  async publish(item: Improvement, files: ImprovementFile[], ready: boolean): Promise<ImprovementPR> {
    if (!item.workspace || !item.baseCommit || !sha(item.baseCommit)) throw new Error("缺少审核工作副本");
    const workspace = item.workspace, branch = `zhishu/improvement-${item.id}`;
    await this.run("gh", ["auth", "status", "--hostname", "github.com"]);
    const login = await this.run("gh", ["api", "user", "--jq", ".login"]);
    if (!/^[A-Za-z0-9-]{1,39}$/.test(login)) throw new Error("GitHub 用户无效");
    const writable = await this.run("gh", ["api", `repos/${REPOSITORY}`, "--jq", ".permissions.push"]);
    const destination = writable === "true" ? REPOSITORY : `${login}/ZhiShu`, head = `${destination.split("/")[0]}:${branch}`;
    if (item.pr) { assertImprovementPR(item.pr); if (item.pr.destination !== destination || item.pr.branch !== branch) throw new Error("GitHub 账号与现有贡献不一致"); }
    const find = async (): Promise<ImprovementPR | undefined> => {
      // REST head 支持 owner:branch；gh pr list 的 --head 只支持分支名，带 owner 会漏查已创建 PR。
      const rows = JSON.parse(await this.run("gh", ["api", `repos/${REPOSITORY}/pulls?state=all&head=${encodeURIComponent(head)}&per_page=1`]));
      if (!rows[0]) return undefined;
      const row = rows[0];
      const pr: ImprovementPR = { url: row.html_url, number: row.number, branch, destination, head: row.head?.sha, state: row.merged_at ? "MERGED" : row.state === "open" ? "OPEN" : "CLOSED" };
      assertImprovementPR(pr); return pr;
    };
    const existing = await find();
    if (existing && existing.state !== "OPEN") throw new Error("该改进包的 PR 已合并或关闭，请刷新结果；不要重复提交");
    const latest = await this.run("git", ["ls-remote", `https://github.com/${REPOSITORY}.git`, "refs/heads/main"]);
    if (latest.split(/\s/)[0] !== item.baseCommit) throw new Error("main 已变化；请保留当前 PR，重新基于最新 main 整理，当前审核不能直接通过");
    if (writable !== "true") {
      await this.run("gh", ["repo", "fork", REPOSITORY, "--clone=false", "--remote=false"]);
      if (await this.run("gh", ["api", `repos/${destination}`, "--jq", ".parent.full_name"]) !== REPOSITORY) throw new Error("贡献仓库不是智枢 Fork");
    }
    const input = path.join(this.root, `request-${randomUUID()}.json`), body = `${input}.md`;
    const request = async (endpoint: string, method: string, payload: unknown): Promise<Record<string, unknown>> => {
      await writeFile(input, JSON.stringify(payload), { mode: 0o600 }); return JSON.parse(await this.run("gh", ["api", endpoint, "--method", method, "--input", input]));
    };
    try {
      const baseTree = await this.git(workspace, ["rev-parse", "HEAD^{tree}"]); if (!sha(baseTree)) throw new Error("基线 tree 无效");
      const tree = await request(`repos/${destination}/git/trees`, "POST", { base_tree: baseTree, tree: files.map((file) => {
        assertReviewPath(file.path); return { path: file.path, mode: "100644", type: "blob", ...(file.after ? { content: file.after } : { sha: null }) };
      }) });
      if (typeof tree.sha !== "string" || !sha(tree.sha)) throw new Error("GitHub tree 无效");
      // 即使上一轮写入后响应丢失，也先查询引用和树，绝不盲目再建分支或覆盖人工更新。
      let remote: string | undefined;
      try { remote = await this.run("gh", ["api", `repos/${destination}/git/ref/heads/${branch}`, "--jq", ".object.sha"]); } catch { /* 创建 ref 本身仍会拒绝同名分支。 */ }
      let identical = false;
      if (remote) {
        if (!sha(remote)) throw new Error("远端分支引用无效");
        const previous = JSON.parse(await this.run("gh", ["api", `repos/${destination}/git/commits/${remote}`]));
        identical = previous.tree?.sha === tree.sha;
        if (!identical && (!item.pr || remote !== item.pr.head)) throw new Error("PR 已有其他修改或上次提交状态不明确，请检查远端后重新审核");
      }
      if (!identical) {
        const created = await request(`repos/${destination}/git/commits`, "POST", { message: `${ready ? "AI 审核同步" : item.pr ? "AI 修订待处理" : "沉淀初稿"}：${item.title}`, tree: tree.sha, parents: [remote ?? item.baseCommit] });
        if (typeof created.sha !== "string" || !sha(created.sha)) throw new Error("GitHub commit 无效");
        if (remote) await request(`repos/${destination}/git/refs/heads/${branch}`, "PATCH", { sha: created.sha, force: false });
        else await request(`repos/${destination}/git/refs`, "POST", { ref: `refs/heads/${branch}`, sha: created.sha });
      }
      await writeFile(body, renderImprovementPRBody(item, files, ready), { mode: 0o600 });
      if (!existing) await this.run("gh", ["pr", "create", "--draft", "--repo", REPOSITORY, "--base", "main", "--head", head, `--title=规则进化：${item.title}`, "--body-file", body]);
      else await this.run("gh", ["pr", "edit", String(existing.number), "--repo", REPOSITORY, "--body-file", body]);
      const result = await find(); if (!result) throw new Error("PR 结果尚未确认，请重试查询");
      // 保持 Draft：本地通过不等于 GitHub CI 通过，最终由维护者操作 ready / merge。
      return result;
    } finally { await rm(input, { force: true }); await rm(body, { force: true }); }
  }
}
