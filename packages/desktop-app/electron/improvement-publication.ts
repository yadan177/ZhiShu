import { downloadPlugins, downloadRulepacks, findLatestPluginRelease, findLatestRelease, type Improvement, type ImprovementPublication } from "../../core/src/index.ts";

/** 只有正式归档的来源提交确实包含 PR 合并提交，才标记对应资产已发布。 */
export async function checkImprovementPublication(item: Improvement, fetcher: typeof fetch = fetch): Promise<ImprovementPublication> {
  const result: ImprovementPublication = { checkedAt: new Date().toISOString() };
  const commit = item.pr?.mergeCommit;
  if (item.pr?.state !== "MERGED" || !commit || !/^[a-f0-9]{40}$/.test(commit)) return { ...result, error: "尚无可验证的 PR 合并提交" };
  const errors: string[] = [];
  for (const kind of ["rules", "plugins"] as const) {
    const prefix = kind === "rules" ? "rulepacks/" : "plugins/";
    if (!item.files?.some((file) => file.path.startsWith(prefix)) && !item.changes.some((change) => change.targetPath.startsWith(prefix))) continue;
    try {
      const release = await (kind === "rules" ? findLatestRelease : findLatestPluginRelease)("yadan177/ZhiShu", fetcher);
      const source = await (kind === "rules" ? downloadRulepacks : downloadPlugins)(release, fetcher);
      try {
        const response = await fetcher(`https://api.github.com/repos/yadan177/ZhiShu/compare/${commit}...${source.sourceCommit}`, {
          headers: { Accept: "application/vnd.github+json", "User-Agent": "ZhiShu" }, signal: AbortSignal.timeout(15_000),
        });
        if (!response.ok) throw new Error(`发布提交核对失败：HTTP ${response.status}`);
        const comparison = await response.json() as { status?: string };
        if (!["ahead", "identical", "behind", "diverged"].includes(comparison.status ?? "")) throw new Error("发布提交核对结果无效");
        if (comparison.status === "ahead" || comparison.status === "identical") result[kind] = { version: release.version, sourceCommit: source.sourceCommit };
      } finally { await source.cleanup(); }
    } catch (error) { errors.push(`${kind === "rules" ? "规则" : "插件"}：${error instanceof Error ? error.message : "发布查询失败"}`); }
  }
  if (errors.length) result.error = errors.join("；");
  return result;
}
