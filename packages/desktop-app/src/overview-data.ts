import type {
  AssetIde,
  InstalledAssetRecord,
  InstalledMcpRecord,
  PluginSource,
  RegisteredProject,
  ToolInspection,
} from "./types";

export function compareSemver(a: string, b: string): number {
  const splitVer = (value: string): [string, string | undefined] => {
    const idx = value.indexOf("-");
    return idx === -1 ? [value, undefined] : [value.slice(0, idx), value.slice(idx + 1)];
  };
  const [aCore, aPre] = splitVer(a);
  const [bCore, bPre] = splitVer(b);
  const aParts = aCore.split(".").map((n) => Number.parseInt(n, 10) || 0);
  const bParts = bCore.split(".").map((n) => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const diff = (aParts[i] ?? 0) - (bParts[i] ?? 0);
    if (diff !== 0) return diff;
  }
  if (!aPre && bPre) return 1;
  if (aPre && !bPre) return -1;
  if (aPre && bPre) return aPre.localeCompare(bPre);
  return 0;
}

export function normalizeDigest(digest?: string): string | undefined {
  if (!digest) return undefined;
  const cleaned = digest.replace(/^sha256:/i, "");
  return /^[a-f0-9]{64}$/i.test(cleaned) ? cleaned.toLowerCase() : undefined;
}

export function projectDisplayName(root: string): string {
  return root.split(/[\\/]/).filter(Boolean).at(-1) ?? root;
}

export type ProjectHealthKind = "healthy" | "uninstalled" | "interrupted" | "invalid" | "unavailable";

export function classifyProjectHealth(item: RegisteredProject): ProjectHealthKind {
  if (item.error || !item.status) return "unavailable";
  if (item.status.interruptedTransactions.length > 0) return "interrupted";
  if (!item.status.installed) return item.status.issues.length > 0 ? "invalid" : "uninstalled";
  return item.status.valid ? "healthy" : "invalid";
}

export interface UpdatablePluginSummary {
  /** 官方无漂移可更新插件套数（跨终端聚合按套去重；单终端作用域下按该终端计数）。 */
  pluginCount: number;
  /** 受影响终端目标数（插件 × 终端）。 */
  targetCount: number;
  /** 因本地漂移自动排除的官方插件目标数。 */
  driftedCount: number;
}

/**
 * 与阶段 1 `AssetOperations.planBatchPluginUpdate` 保持同一计数口径：
 * 仅统计官方预设岗位插件（排除独立 Skill 与本地私有导入），且目标终端可用、无本地漂移。
 */
export function summarizeUpdatableOfficialPlugins(
  sources: readonly PluginSource[],
  installedAssets: readonly InstalledAssetRecord[],
  tools: readonly ToolInspection[],
  scopeToolId?: AssetIde,
): UpdatablePluginSummary {
  const latestByName = new Map<string, PluginSource>();
  for (const source of sources) {
    if (source.kind !== "capability-plugin" || !source.preset) continue;
    const prev = latestByName.get(source.name);
    if (!prev || compareSemver(source.version, prev.version) > 0) {
      latestByName.set(source.name, source);
    }
  }
  const availableTools = new Set(tools.filter((tool) => tool.available).map((tool) => tool.id));
  const updatablePlugins = new Set<string>();
  let targetCount = 0;
  let driftedCount = 0;

  for (const rec of installedAssets) {
    if (rec.kind !== "capability-plugin") continue;
    if (scopeToolId && rec.target.ideId !== scopeToolId) continue;
    if (tools.length > 0 && !availableTools.has(rec.target.ideId)) continue;
    const name = rec.sourceKey.split("@")[0].replace(/^skill\./, "");
    const latest = latestByName.get(name);
    if (!latest) continue;
    const cmp = compareSemver(latest.version, rec.version);
    const latestDigest = normalizeDigest(latest.sourceDigest);
    const recDigest = normalizeDigest(rec.sourceDigest);
    const hasUpdate = cmp > 0 || (cmp === 0 && Boolean(latestDigest && recDigest && latestDigest !== recDigest));
    if (!hasUpdate) continue;
    if (rec.issues.length > 0) {
      driftedCount++;
      continue;
    }
    updatablePlugins.add(latest.name);
    targetCount++;
  }

  return { pluginCount: updatablePlugins.size, targetCount, driftedCount };
}

export interface OverviewSummary {
  zeroState: boolean;
  totalProjects: number;
  healthyProjects: number;
  attentionProjects: number;
  installedPluginsCount: number;
  installedSkillsCount: number;
  installedMcpsCount: number;
  updatableOfficialPlugins: UpdatablePluginSummary;
  availableToolsCount: number;
  totalToolsCount: number;
}

export function buildOverviewSummary(input: {
  projects: readonly RegisteredProject[];
  sources: readonly PluginSource[];
  installedAssets: readonly InstalledAssetRecord[];
  installedMcps: readonly InstalledMcpRecord[];
  tools: readonly ToolInspection[];
  snapshotLoaded: boolean;
}): OverviewSummary {
  let healthyProjects = 0;
  let attentionProjects = 0;
  for (const project of input.projects) {
    const kind = classifyProjectHealth(project);
    if (kind === "healthy") healthyProjects++;
    else if (kind === "invalid" || kind === "interrupted" || kind === "unavailable") attentionProjects++;
  }

  const installedPluginsCount = input.installedAssets.filter((item) => item.kind === "capability-plugin").length;
  const installedSkillsCount = input.installedAssets.filter((item) => item.kind === "skill").length;
  const installedMcpsCount = input.installedMcps.length;
  const updatableOfficialPlugins = summarizeUpdatableOfficialPlugins(input.sources, input.installedAssets, input.tools);
  const availableToolsCount = input.tools.filter((tool) => tool.available).length;

  // AC-11.15：零项目且零已装插件时自动进入冷启动 3 步引导；完成任一项后切回常态总览。
  const zeroState = input.snapshotLoaded && input.projects.length === 0 && installedPluginsCount === 0;

  return {
    zeroState,
    totalProjects: input.projects.length,
    healthyProjects,
    attentionProjects,
    installedPluginsCount,
    installedSkillsCount,
    installedMcpsCount,
    updatableOfficialPlugins,
    availableToolsCount,
    totalToolsCount: input.tools.length,
  };
}
