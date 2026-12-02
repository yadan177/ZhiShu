import { useMemo } from "react";
import {
  ArrowClockwise,
  ArrowRight,
  BookOpen,
  CheckCircle,
  Cpu,
  FolderSimple,
  GitDiff,
  MagnifyingGlass,
  Plug,
  SquaresFour,
  WarningCircle,
  Wrench,
} from "@phosphor-icons/react";
import { APP_COPY, formatPlatformList } from "./copy";
import { getNavigationData } from "./navigation-data";
import { buildOverviewSummary, classifyProjectHealth, projectDisplayName } from "./overview-data";
import { useNavigationData } from "./useNavigationData";
import type { DesktopApi, RegisteredProject } from "./types";

interface OverviewPageProps {
  api?: DesktopApi;
  projects: RegisteredProject[];
  evolutionBadgeCount: number;
  busy: boolean;
  unavailable: boolean;
  error: string;
  notice: string;
  onRefreshProjects: () => void;
  onAddProject: () => void;
  onSelectProject: (root: string) => void;
  onRecoverProject: (root: string) => void;
  onOpenCommandPalette: () => void;
  onNavigateProjects: () => void;
  onNavigateAssets: (tab?: "plugins" | "skills" | "mcp") => void;
  onNavigateTools: () => void;
  onNavigateEvolution: () => void;
  onOpenDocs: (slug?: string) => void;
}

const TOOL_LABELS: Record<string, string> = {
  codex: "OpenAI Codex",
  antigravity: "Antigravity",
  traework: "TRAE / TraeWork",
  generic: "通用标准目录",
};

function projectBadgeMeta(item: RegisteredProject): { label: string; tone: string } {
  const health = classifyProjectHealth(item);
  switch (health) {
    case "unavailable": return { label: APP_COPY.status.unavailable, tone: "badge--danger" };
    case "interrupted": return { label: APP_COPY.status.interrupted, tone: "badge--warning" };
    case "invalid": return { label: APP_COPY.status.invalid, tone: "badge--danger" };
    case "uninstalled": return { label: APP_COPY.status.uninstalled, tone: "badge--muted" };
    default: return { label: APP_COPY.status.healthy, tone: "badge--success" };
  }
}

export function OverviewPage({
  api,
  projects,
  evolutionBadgeCount,
  busy,
  unavailable,
  error,
  notice,
  onRefreshProjects,
  onAddProject,
  onSelectProject,
  onRecoverProject,
  onOpenCommandPalette,
  onNavigateProjects,
  onNavigateAssets,
  onNavigateTools,
  onNavigateEvolution,
  onOpenDocs,
}: OverviewPageProps) {
  const navigation = useNavigationData(api);
  const sources = navigation.sources ?? [];
  const snapshot = navigation.snapshot;
  const tools = snapshot?.tools ?? [];
  const installedAssets = snapshot?.assets ?? [];
  const installedMcps = snapshot?.mcps ?? [];
  const snapshotLoading = Boolean(api && snapshot === undefined && !navigation.errors.snapshot);
  const snapshotLoaded = !api || snapshot !== undefined;

  const summary = useMemo(
    () =>
      buildOverviewSummary({
        projects,
        sources,
        installedAssets,
        installedMcps,
        tools,
        snapshotLoaded,
      }),
    [projects, sources, installedAssets, installedMcps, tools, snapshotLoaded],
  );

  const combinedError = error || Object.values(navigation.errors).filter(Boolean).join("；");
  const isMac = typeof navigator !== "undefined" && navigator.platform.toLowerCase().includes("mac");

  function handleRefreshAll(): void {
    onRefreshProjects();
    if (api) {
      const store = getNavigationData(api);
      void store.refresh(true);
      void store.checkUpdates(true);
    }
  }

  return (
    <div className="workspace-scroll overview-page">
      <header className="page-header">
        <div className="page-header-left">
          <h1>中枢总览</h1>
          <span className="badge badge--brand">智枢规则库</span>
          <span className="badge badge--muted">规则基线 v2.2.0</span>
        </div>
        <div className="page-header-actions">
          <button
            className="secondary-button command-trigger"
            type="button"
            onClick={onOpenCommandPalette}
            disabled={busy}
          >
            <MagnifyingGlass size={15} aria-hidden="true" />
            <span>搜索或跳转</span>
            <kbd>{isMac ? "⌘K" : "Ctrl+K"}</kbd>
          </button>
          <button
            type="button"
            className="secondary-button"
            onClick={handleRefreshAll}
            disabled={busy || unavailable}
          >
            <ArrowClockwise size={15} aria-hidden="true" />
            {APP_COPY.actions.refresh}
          </button>
        </div>
      </header>

      {combinedError && (
        <div className="feedback-error" role="alert">
          <WarningCircle size={17} style={{ flex: "none", marginTop: 1 }} />
          <span>{combinedError}</span>
        </div>
      )}
      {notice && (
        <div className="feedback-notice" role="status">
          <CheckCircle size={17} style={{ flex: "none" }} />
          <span>{notice}</span>
        </div>
      )}

      {summary.zeroState ? (
        /* M0-S01b · 首次使用冷启动引导态 */
        <section className="onboarding-shell" aria-label="首次配置引导">
          <div className="surface-card onboarding-tools-strip">
            <div className="onboarding-tools-head">
              <strong>本机 AI 终端探测</strong>
              <span className="badge badge--muted">
                {snapshotLoading ? "检测中…" : `${summary.availableToolsCount}/${summary.totalToolsCount} 可用`}
              </span>
            </div>
            <div className="onboarding-tools-chips">
              {tools.length === 0 ? (
                <span className="mono-inline">{snapshotLoading ? "正在探测本机 AI 终端…" : "暂未发现已安装终端"}</span>
              ) : (
                tools.map((tool) => (
                  <span
                    key={tool.id}
                    className={`badge ${tool.available ? "badge--success" : "badge--muted"}`}
                    title={tool.displayPath}
                  >
                    {TOOL_LABELS[tool.id] ?? tool.name} · {tool.statusLabel}
                  </span>
                ))
              )}
            </div>
          </div>

          <div className="onboarding-steps">
            <article className="surface-card onboarding-card">
              <div className="onboarding-step-num">01</div>
              <h2>添加首个项目</h2>
              <div className="onboarding-card-meta">
                <span className="badge badge--muted">多端共用 AGENTS.md</span>
                <span className="badge badge--muted">保护 overrides.md</span>
              </div>
              <div className="onboarding-card-actions">
                <button
                  type="button"
                  className="primary-button"
                  disabled={busy || unavailable}
                  onClick={onAddProject}
                >
                  <FolderSimple size={15} aria-hidden="true" />
                  {APP_COPY.actions.addProject}
                </button>
              </div>
            </article>

            <article className="surface-card onboarding-card">
              <div className="onboarding-step-num">02</div>
              <h2>装配岗位插件</h2>
              <div className="onboarding-card-meta">
                <span className="badge badge--muted">6 套岗位插件 · 48 项技能</span>
              </div>
              <div className="onboarding-card-actions">
                <button
                  type="button"
                  className="secondary-button"
                  disabled={busy}
                  onClick={() => onNavigateAssets("plugins")}
                >
                  <SquaresFour size={15} aria-hidden="true" />
                  前往能力中心
                </button>
              </div>
            </article>

            <article className="surface-card onboarding-card">
              <div className="onboarding-step-num">03</div>
              <h2>按需接入 MCP 与手册</h2>
              <div className="onboarding-card-meta">
                <span className="badge badge--mcp">stdio / Streamable HTTP</span>
                <span className="badge badge--brand">离线人机双读手册</span>
              </div>
              <div className="onboarding-card-actions">
                <button
                  type="button"
                  className="secondary-button"
                  disabled={busy}
                  onClick={() => onNavigateAssets("mcp")}
                >
                  <Plug size={15} aria-hidden="true" />
                  配置 MCP
                </button>
                <button
                  type="button"
                  className="text-button"
                  disabled={busy}
                  onClick={() => onOpenDocs("01-快速开始")}
                >
                  <BookOpen size={15} aria-hidden="true" />
                  打开产品文档
                </button>
              </div>
            </article>
          </div>
        </section>
      ) : (
        /* M0-S01 · 常态中枢总览 */
        <>
          <section className="kpi-grid" aria-label="中枢态势指标">
            <button type="button" className="kpi-card" onClick={onNavigateProjects} disabled={busy}>
              <div className="kpi-card-top">
                <span className="kpi-label">项目规范</span>
                <FolderSimple size={18} aria-hidden="true" />
              </div>
              <div className="kpi-value">
                <strong>{summary.healthyProjects}</strong>
                <span>/ {summary.totalProjects}</span>
              </div>
              <div className="kpi-foot">
                {summary.attentionProjects > 0 ? (
                  <span className="badge badge--danger">{summary.attentionProjects} 项需处理</span>
                ) : (
                  <span className="badge badge--success">全部正常</span>
                )}
              </div>
            </button>

            <button type="button" className="kpi-card" onClick={() => onNavigateAssets("plugins")} disabled={busy}>
              <div className="kpi-card-top">
                <span className="kpi-label">岗位插件</span>
                <SquaresFour size={18} aria-hidden="true" />
              </div>
              <div className="kpi-value">
                <strong>{snapshotLoading ? "…" : summary.installedPluginsCount}</strong>
                <span>已装目标</span>
              </div>
              <div className="kpi-foot">
                {summary.updatableOfficialPlugins.pluginCount > 0 ? (
                  <span className="badge badge--brand">
                    {summary.updatableOfficialPlugins.pluginCount} 套可更新
                  </span>
                ) : summary.updatableOfficialPlugins.driftedCount > 0 ? (
                  <span className="badge badge--warning">
                    {summary.updatableOfficialPlugins.driftedCount} 处漂移
                  </span>
                ) : (
                  <span className="badge badge--muted">
                    独立技能 {summary.installedSkillsCount}
                  </span>
                )}
              </div>
            </button>

            <button type="button" className="kpi-card" onClick={onNavigateTools} disabled={busy}>
              <div className="kpi-card-top">
                <span className="kpi-label">AI 终端</span>
                <Cpu size={18} aria-hidden="true" />
              </div>
              <div className="kpi-value">
                <strong>{snapshotLoading ? "…" : summary.availableToolsCount}</strong>
                <span>/ {summary.totalToolsCount}</span>
              </div>
              <div className="kpi-foot">
                <span className="badge badge--mcp">{summary.installedMcpsCount} 项 MCP</span>
              </div>
            </button>

            <button type="button" className="kpi-card" onClick={onNavigateEvolution} disabled={busy}>
              <div className="kpi-card-top">
                <span className="kpi-label">组织进化</span>
                <GitDiff size={18} aria-hidden="true" />
              </div>
              <div className="kpi-value">
                <strong>{evolutionBadgeCount}</strong>
                <span>待审改进包</span>
              </div>
              <div className="kpi-foot">
                <span className={`badge ${evolutionBadgeCount > 0 ? "badge--brand" : "badge--muted"}`}>
                  {evolutionBadgeCount > 0 ? "前往审阅" : "无积压"}
                </span>
              </div>
            </button>
          </section>

          <div className="overview-grid">
            <section className="surface-card overview-projects-card" aria-label="项目健康矩阵">
              <div className="card-header">
                <div className="page-header-left">
                  <h2>项目健康矩阵</h2>
                  <span className="badge badge--muted">{projects.length}</span>
                </div>
                <div className="asset-actions">
                  <button
                    type="button"
                    className="secondary-button btn-compact"
                    onClick={onAddProject}
                    disabled={busy || unavailable}
                  >
                    {APP_COPY.actions.addProject}
                  </button>
                  <button type="button" className="text-button" onClick={onNavigateProjects} disabled={busy}>
                    全部项目
                    <ArrowRight size={14} aria-hidden="true" />
                  </button>
                </div>
              </div>

              {projects.length === 0 ? (
                <div className="empty-state">
                  <span>{APP_COPY.empty.projects}</span>
                  <button
                    type="button"
                    className="primary-button"
                    onClick={onAddProject}
                    disabled={busy || unavailable}
                  >
                    <FolderSimple size={15} aria-hidden="true" />
                    {APP_COPY.actions.addProject}
                  </button>
                </div>
              ) : (
                <div className="overview-matrix">
                  {projects.slice(0, 6).map((item) => {
                    const badge = projectBadgeMeta(item);
                    const interrupted = (item.status?.interruptedTransactions.length ?? 0) > 0;
                    return (
                      <div className="overview-matrix-row" key={item.root}>
                        <div className="overview-matrix-main">
                          <div className="overview-matrix-title">
                            <button
                              type="button"
                              className="project-name-btn"
                              disabled={busy || Boolean(item.error)}
                              onClick={() => onSelectProject(item.root)}
                              title={item.root}
                            >
                              {projectDisplayName(item.root)}
                            </button>
                            <span className={`badge ${badge.tone}`}>{badge.label}</span>
                            {item.status?.installed && item.status.version && (
                              <span className="badge badge--muted">{item.status.version}</span>
                            )}
                          </div>
                          <div className="overview-matrix-sub" title={item.root}>
                            {item.error
                              ? item.error
                              : item.status?.installed
                                ? `${formatPlatformList(item.status.targets)} · ${item.status.rulepacks.length} 个规则包`
                                : item.root}
                          </div>
                        </div>
                        <div className="overview-matrix-actions">
                          {interrupted && (
                            <button
                              type="button"
                              className="secondary-button btn-compact"
                              disabled={busy}
                              onClick={() => onRecoverProject(item.root)}
                            >
                              <Wrench size={13} aria-hidden="true" />
                              恢复中断
                            </button>
                          )}
                          <button
                            type="button"
                            className="text-button"
                            disabled={busy || Boolean(item.error)}
                            onClick={() => onSelectProject(item.root)}
                          >
                            配置
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <div className="overview-side-col">
              <section className="surface-card" aria-label="AI 终端概况">
                <div className="card-header">
                  <h2>AI 终端概况</h2>
                  <button type="button" className="text-button" onClick={onNavigateTools} disabled={busy}>
                    终端清单
                    <ArrowRight size={14} aria-hidden="true" />
                  </button>
                </div>
                {snapshotLoading ? (
                  <div className="mono-inline" role="status">正在检测终端…</div>
                ) : tools.length === 0 ? (
                  <div className="mono-inline">暂未检测到终端</div>
                ) : (
                  <div className="overview-tools-list">
                    {tools.map((tool) => {
                      const total = tool.counts.plugins + tool.counts.skills + tool.counts.mcps;
                      return (
                        <button
                          key={tool.id}
                          type="button"
                          className="overview-tool-row"
                          onClick={onNavigateTools}
                          disabled={busy}
                        >
                          <div className="overview-tool-left">
                            <strong>{TOOL_LABELS[tool.id] ?? tool.name}</strong>
                            <span className={`badge ${tool.available ? "badge--success" : "badge--muted"}`}>
                              {tool.statusLabel}
                            </span>
                          </div>
                          <span className="mono-inline">
                            {total === 0 ? "0 项" : `插件 ${tool.counts.plugins} · 技能 ${tool.counts.skills} · MCP ${tool.counts.mcps}`}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>

              <section className="surface-card overview-quick-card" aria-label="快捷入口">
                <div className="card-header">
                  <h2>协同入口</h2>
                </div>
                <div className="overview-quick-list">
                  {summary.updatableOfficialPlugins.pluginCount > 0 && (
                    <button
                      type="button"
                      className="overview-quick-row"
                      onClick={() => onNavigateAssets("plugins")}
                      disabled={busy}
                    >
                      <SquaresFour size={16} aria-hidden="true" />
                      <span>批量更新官方岗位插件</span>
                      <span className="badge badge--brand">
                        {summary.updatableOfficialPlugins.pluginCount} 套可更新
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="overview-quick-row"
                    onClick={onNavigateEvolution}
                    disabled={busy}
                  >
                    <GitDiff size={16} aria-hidden="true" />
                    <span>规则进化工作台</span>
                    <span className={`badge ${evolutionBadgeCount > 0 ? "badge--brand" : "badge--muted"}`}>
                      {evolutionBadgeCount} 待审
                    </span>
                  </button>
                  <button
                    type="button"
                    className="overview-quick-row"
                    onClick={() => onOpenDocs("01-快速开始")}
                    disabled={busy}
                  >
                    <BookOpen size={16} aria-hidden="true" />
                    <span>内置人机双读产品文档</span>
                    <span className="badge badge--muted">离线可读</span>
                  </button>
                </div>
              </section>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
