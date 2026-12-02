import { useMemo, useState } from "react";
import {
  ArrowClockwise,
  Check,
  CheckCircle,
  FolderSimple,
  MagnifyingGlass,
  Minus,
  Plus,
  Question,
  Sparkle,
  Trash,
  WarningCircle,
  Wrench,
} from "@phosphor-icons/react";
import {
  APP_COPY,
  PLATFORM_LIST,
  RULEPACK_BY_ID,
  RULEPACK_GROUPS,
  STACK_LABELS,
  formatPlatformList,
  resolveImplicitDependencies,
  rulePackDisplayName,
} from "./copy";
import { classifyProjectHealth, projectDisplayName } from "./overview-data";
import { RULE_INSTALL_OPTIONS, countRuleInstallSelections, ruleInstallOptionState } from "./rule-selection";
import type {
  PlatformChoice,
  ProjectStatus,
  RegisteredProject,
  RuleMode,
  UpdateCheck,
} from "./types";

interface ProjectsWorkbenchProps {
  projects: RegisteredProject[];
  status?: ProjectStatus;
  mode: RuleMode;
  selectedRulepacks: string[];
  selectedTargets: PlatformChoice[];
  updateCheck?: UpdateCheck;
  busy: boolean;
  unavailable: boolean;
  error: string;
  notice: string;
  onRefreshProjects: () => void;
  onRefreshProject: () => void;
  onAddProject: () => void;
  onSelectProject: (root: string) => void;
  onForgetProject: (root: string) => void;
  onChangeMode: (mode: RuleMode) => void;
  onToggleRulepack: (packId: string) => void;
  onApplyRecommendation: () => void;
  onToggleTarget: (target: PlatformChoice) => void;
  onRecover: (root?: string) => void;
  onCheckUpdate: () => void;
  onOpenPreview: () => void;
  onPreviewRepair: () => void;
  onPreviewForceUninstall: () => void;
  onOpenDocs: (slug: string) => void;
}

function badgeForProject(item: RegisteredProject): { label: string; tone: string } {
  switch (classifyProjectHealth(item)) {
    case "unavailable": return { label: APP_COPY.status.unavailable, tone: "badge--danger" };
    case "interrupted": return { label: APP_COPY.status.interrupted, tone: "badge--warning" };
    case "invalid": return { label: APP_COPY.status.invalid, tone: "badge--danger" };
    case "uninstalled": return { label: APP_COPY.status.uninstalled, tone: "badge--muted" };
    default: return { label: APP_COPY.status.healthy, tone: "badge--success" };
  }
}

export function ProjectsWorkbench({
  projects,
  status,
  mode,
  selectedRulepacks,
  selectedTargets,
  updateCheck,
  busy,
  unavailable,
  error,
  notice,
  onRefreshProjects,
  onRefreshProject,
  onAddProject,
  onSelectProject,
  onForgetProject,
  onChangeMode,
  onToggleRulepack,
  onApplyRecommendation,
  onToggleTarget,
  onRecover,
  onCheckUpdate,
  onOpenPreview,
  onPreviewRepair,
  onPreviewForceUninstall,
  onOpenDocs,
}: ProjectsWorkbenchProps) {
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => {
    const keyword = query.trim().toLocaleLowerCase();
    if (!keyword) return projects;
    return projects.filter((item) => {
      const name = projectDisplayName(item.root).toLocaleLowerCase();
      return name.includes(keyword) || item.root.toLocaleLowerCase().includes(keyword);
    });
  }, [projects, query]);

  const implicitDeps = useMemo(() => resolveImplicitDependencies(selectedRulepacks), [selectedRulepacks]);
  const extraRulepacks = useMemo(
    () =>
      [...new Set([...(status?.rulepacks ?? []), ...selectedRulepacks])]
        .filter((id) => !RULEPACK_BY_ID[id])
        .map((id) => ({ id, name: id, rulepacks: [id] })),
    [status, selectedRulepacks],
  );
  const isPackAvailable = (packId: string): boolean => Boolean(RULEPACK_BY_ID[packId]);

  const interrupted = (status?.interruptedTransactions.length ?? 0) > 0;
  const hasOrphanLock = Boolean(status && !status.installed && status.issues.length > 0);
  const hasInvalidInstalled = Boolean(status && status.installed && !status.valid);
  const installDisabled =
    busy ||
    !status ||
    status.installed ||
    hasOrphanLock ||
    interrupted ||
    selectedRulepacks.length === 0 ||
    selectedTargets.length === 0;
  const updateDisabled =
    busy ||
    !status ||
    !status.installed ||
    !status.valid ||
    interrupted ||
    selectedRulepacks.length === 0 ||
    selectedTargets.length === 0;
  const uninstallDisabled = busy || !status || !status.installed || interrupted;

  const primaryDisabled =
    mode === "install" ? installDisabled : mode === "update" ? updateDisabled : uninstallDisabled;

  const primaryLabel = busy
    ? APP_COPY.actions.processing
    : mode === "install"
      ? APP_COPY.actions.previewDelta
      : mode === "update"
        ? updateCheck?.available
          ? APP_COPY.actions.previewUpdate
          : APP_COPY.actions.checkUpdate
        : APP_COPY.actions.previewUninstall;

  const handlePrimary = (): void => {
    if (mode === "update" && !updateCheck?.available) {
      onCheckUpdate();
      return;
    }
    onOpenPreview();
  };

  const renderPackItem = (
    pack: { id: string; name: string; rulepacks: readonly string[] },
    disabledAll: boolean,
  ) => {
    const available = pack.rulepacks.every(isPackAvailable);
    const checked = ruleInstallOptionState(pack, selectedRulepacks, implicitDeps);
    const selected = pack.rulepacks.some((id) => selectedRulepacks.includes(id));
    const implicit = !selected && checked !== false;
    const disabled = disabledAll || !available;
    return (
      <button
        type="button"
        key={pack.id}
        role="checkbox"
        aria-checked={checked}
        className={`rulepack-item${selected ? " selected" : implicit ? " implicit" : ""}`}
        disabled={disabled}
        onClick={() => onToggleRulepack(pack.id)}
        title={pack.rulepacks.join(" · ")}
      >
        <span className="check-box" aria-hidden="true">
          {checked === "mixed" ? <Minus size={11} weight="bold" /> : checked && <Check size={11} weight="bold" />}
        </span>
        <span className="rulepack-item-body">
          <span className="rulepack-item-top">
            <span className="rulepack-item-name">{pack.name}</span>
            {checked === "mixed" ? (
              <span className="badge badge--muted">部分已选</span>
            ) : (
              implicit && <span className="badge badge--brand">自动依赖</span>
            )}
            {!available && <span className="badge badge--muted">未包含</span>}
          </span>
          <span className="rulepack-item-id">
            {pack.rulepacks.length > 1 ? "开发规则 · 文档规则" : pack.id}
          </span>
        </span>
      </button>
    );
  };

  const renderRulepackMatrix = (disabledAll: boolean) => (
    <div className="rulepack-groups">
      {RULEPACK_GROUPS.map((group) => {
        const items = RULE_INSTALL_OPTIONS.filter((item) => item.group === group.id);
        return (
          <div key={group.id}>
            <div className="rulepack-group-title">{group.title}</div>
            <div className="rulepack-grid">{items.map((pack) => renderPackItem(pack, disabledAll))}</div>
          </div>
        );
      })}
      {extraRulepacks.length > 0 && (
        <div key="extra">
          <div className="rulepack-group-title">自定义 / 扩展规则包</div>
          <div className="rulepack-grid">{extraRulepacks.map((pack) => renderPackItem(pack, disabledAll))}</div>
        </div>
      )}
    </div>
  );

  const renderPlatformMatrix = (disabledAll: boolean) => (
    <div className="platform-grid" role="group" aria-label="适用 AI 工具">
      {PLATFORM_LIST.map((platform) => {
        const selected = selectedTargets.includes(platform.id);
        return (
          <button
            type="button"
            key={platform.id}
            role="checkbox"
            aria-checked={selected}
            className={`platform-chip${selected ? " selected" : ""}`}
            disabled={disabledAll}
            onClick={() => onToggleTarget(platform.id)}
          >
            <span className="check-box" aria-hidden="true">
              {selected && <Check size={11} weight="bold" />}
            </span>
            <span className="platform-chip-text">
              <span className="platform-chip-name">{platform.name}</span>
              <span className="platform-chip-tag">{platform.tag}</span>
            </span>
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="master-detail">
      {/* 左栏：已登记项目主列表 */}
      <aside className="master-pane" aria-label="项目列表">
        <header className="master-pane-header">
          <div className="master-pane-title">
            <h1>项目规范</h1>
            <span className="badge badge--muted">{projects.length}</span>
          </div>
          <div className="master-pane-actions">
            <button
              type="button"
              className="icon-button"
              title="刷新项目列表"
              aria-label="刷新项目列表"
              onClick={onRefreshProjects}
              disabled={busy || unavailable}
            >
              <ArrowClockwise size={15} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="primary-button btn-compact"
              onClick={onAddProject}
              disabled={busy || unavailable}
            >
              <Plus size={14} aria-hidden="true" />
              添加
            </button>
          </div>
        </header>

        <div className="master-pane-search">
          <MagnifyingGlass size={14} aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索项目名称或路径"
            aria-label="搜索项目"
          />
        </div>

        <div className="master-list" role="list">
          {filtered.length === 0 ? (
            <div className="master-empty">
              <span>{projects.length === 0 ? APP_COPY.empty.projects : APP_COPY.empty.searchProjects}</span>
              {projects.length === 0 && (
                <button
                  type="button"
                  className="secondary-button btn-compact"
                  onClick={onAddProject}
                  disabled={busy || unavailable}
                >
                  <FolderSimple size={14} aria-hidden="true" />
                  {APP_COPY.actions.addProject}
                </button>
              )}
            </div>
          ) : (
            filtered.map((item) => {
              const badge = badgeForProject(item);
              const selected = status?.root === item.root;
              const itemInterrupted = (item.status?.interruptedTransactions.length ?? 0) > 0;
              return (
                <div
                  key={item.root}
                  role="listitem"
                  className={`master-item${selected ? " active" : ""}`}
                >
                  <button
                    type="button"
                    className="master-item-main"
                    disabled={busy || Boolean(item.error)}
                    aria-current={selected ? "true" : undefined}
                    onClick={() => onSelectProject(item.root)}
                    title={item.root}
                  >
                    <div className="master-item-top">
                      <strong>{projectDisplayName(item.root)}</strong>
                      <span className={`badge ${badge.tone}`}>{badge.label}</span>
                    </div>
                    <div className="master-item-path">{item.root}</div>
                    <div className="master-item-meta">
                      {item.error ? (
                        <span className="inline-issue">{item.error}</span>
                      ) : item.status?.installed ? (
                        <>
                          {item.status.version && <span>{item.status.version}</span>}
                          <span>·</span>
                          <span>{item.status.rulepacks.length} 包</span>
                        </>
                      ) : item.status && item.status.detection.stacks.length > 0 ? (
                        <span>
                          {item.status.detection.stacks
                            .slice(0, 2)
                            .map((s) => STACK_LABELS[s.id] ?? s.id)
                            .join(" / ")}
                        </span>
                      ) : (
                        <span>未安装规则</span>
                      )}
                    </div>
                  </button>
                  <div className="master-item-tools">
                    {itemInterrupted && (
                      <button
                        type="button"
                        className="icon-button"
                        title={APP_COPY.actions.recoverInterrupted}
                        aria-label={`恢复 ${projectDisplayName(item.root)} 中断事务`}
                        disabled={busy}
                        onClick={() => onRecover(item.root)}
                      >
                        <Wrench size={14} aria-hidden="true" />
                      </button>
                    )}
                    <button
                      type="button"
                      className="icon-button danger"
                      title={APP_COPY.actions.removeFromList}
                      aria-label={`从列表移出 ${projectDisplayName(item.root)}`}
                      disabled={busy}
                      onClick={() => onForgetProject(item.root)}
                    >
                      <Trash size={14} aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* 右栏：项目规则详情与配置 */}
      <section className="detail-pane" aria-label="项目规则配置">
        {!status ? (
          <div className="workspace-scroll detail-empty-scroll">
            {error && (
              <div className="feedback-error" role="alert">
                <WarningCircle size={17} style={{ flex: "none" }} />
                <span>{error}</span>
              </div>
            )}
            {notice && (
              <div className="feedback-notice" role="status">
                <CheckCircle size={17} style={{ flex: "none" }} />
                <span>{notice}</span>
              </div>
            )}
            <div className="empty-state">
              <span>{projects.length === 0 ? APP_COPY.empty.projects : APP_COPY.empty.selectProject}</span>
              {projects.length === 0 && (
                <button
                  type="button"
                  className="primary-button"
                  onClick={onAddProject}
                  disabled={busy || unavailable}
                >
                  <FolderSimple size={15} aria-hidden="true" />
                  {APP_COPY.actions.addProject}
                </button>
              )}
            </div>
          </div>
        ) : (
          <>
            <div className="workspace-scroll detail-scroll">
              <header className="detail-header">
                <div className="detail-header-title">
                  <h2>{projectDisplayName(status.root)}</h2>
                  <span className="mono-inline" title={status.root}>
                    {status.root}
                  </span>
                </div>
                <div className="page-header-actions">
                  <button
                    type="button"
                    className="secondary-button btn-compact"
                    onClick={onRefreshProject}
                    disabled={busy || unavailable}
                  >
                    <ArrowClockwise size={14} aria-hidden="true" />
                    重新检测
                  </button>
                  <nav className="segmented" aria-label="规则操作模式">
                    <button
                      type="button"
                      className={mode === "install" ? "active" : ""}
                      disabled={busy}
                      onClick={() => onChangeMode("install")}
                    >
                      {APP_COPY.modes.install}
                    </button>
                    <button
                      type="button"
                      className={mode === "update" ? "active" : ""}
                      disabled={busy}
                      onClick={() => onChangeMode("update")}
                    >
                      {APP_COPY.modes.update}
                    </button>
                    <button
                      type="button"
                      className={mode === "uninstall" ? "active" : ""}
                      disabled={busy}
                      onClick={() => onChangeMode("uninstall")}
                    >
                      {APP_COPY.modes.uninstall}
                    </button>
                  </nav>
                </div>
              </header>

              <div className="status-strip">
                <div className="status-strip-group">
                  <span
                    className={`badge ${
                      interrupted
                        ? "badge--warning"
                        : !status.installed
                          ? status.issues.length > 0
                            ? "badge--danger"
                            : "badge--muted"
                          : status.valid
                            ? "badge--success"
                            : "badge--danger"
                    }`}
                  >
                    {interrupted
                      ? APP_COPY.status.interrupted
                      : !status.installed
                        ? status.issues.length > 0
                          ? APP_COPY.status.invalid
                          : APP_COPY.status.uninstalled
                        : status.valid
                          ? APP_COPY.status.healthy
                          : APP_COPY.status.invalid}
                  </span>
                  <span className="badge badge--brand">智枢规则库</span>
                  {status.installed && (
                    <>
                      {status.version && <span className="badge badge--muted">{status.version}</span>}
                      {status.targets.length > 0 && (
                        <span className="mono-inline">{formatPlatformList(status.targets)}</span>
                      )}
                    </>
                  )}
                  {!status.installed &&
                    status.detection.stacks.map((stack) => (
                      <span
                        className="badge badge--brand"
                        key={stack.id}
                        title={stack.evidence.map((ev) => `${ev.path}：${ev.reason}`).join("；")}
                      >
                        已识别 {STACK_LABELS[stack.id] ?? stack.id}
                      </span>
                    ))}
                </div>
                <div className="status-strip-group">
                  <span className="mono-inline">{status.overridesPath ?? ".agent-rules/overrides.md"}</span>
                  <span className={`badge ${status.overridesExists ? "badge--success" : "badge--muted"}`}>
                    {status.overridesExists ? "本地覆盖已保留" : "安装时自动创建"}
                  </span>
                  <button
                    type="button"
                    className="icon-button"
                    title="查看项目规则与本地覆盖说明"
                    aria-label="查看项目规则与本地覆盖说明"
                    onClick={() => onOpenDocs("04-项目规则与本地覆盖")}
                  >
                    <Question size={14} aria-hidden="true" />
                  </button>
                </div>
              </div>

              {interrupted && (
                <div className="alert-banner" role="alert">
                  <div className="alert-banner-body">
                    <WarningCircle size={18} style={{ flex: "none" }} />
                    <span>
                      检测到 {status.interruptedTransactions.length} 个中断未完成事务（
                      {status.interruptedTransactions.map((item) => projectDisplayName(item)).join("、")}）
                    </span>
                  </div>
                  <button type="button" className="secondary-button" onClick={() => onRecover(status.root)} disabled={busy}>
                    <Wrench size={14} aria-hidden="true" />
                    {APP_COPY.actions.recoverInterrupted}
                  </button>
                </div>
              )}

              {!interrupted && (hasInvalidInstalled || hasOrphanLock) && (
                <div className="alert-banner danger" role="alert">
                  <div className="alert-banner-body">
                    <WarningCircle size={18} style={{ flex: "none" }} />
                    <span>
                      {status.issues[0]?.message ?? "项目规则状态异常"}
                      {status.issues.length > 1 ? `（共 ${status.issues.length} 项）` : ""}
                    </span>
                  </div>
                  <div className="asset-actions">
                    {hasInvalidInstalled && (
                      <button
                        type="button"
                        className="primary-button btn-compact"
                        onClick={onPreviewRepair}
                        disabled={busy || unavailable}
                      >
                        {APP_COPY.actions.previewRepair}
                      </button>
                    )}
                    <button
                      type="button"
                      className="danger-outline-button btn-compact"
                      onClick={onPreviewForceUninstall}
                      disabled={busy || unavailable}
                    >
                      {hasOrphanLock ? "清理孤立锁文件" : APP_COPY.actions.previewForceUninstall}
                    </button>
                  </div>
                </div>
              )}

              {mode === "install" && (
                <>
                  <section className="surface-card">
                    <div className="card-header">
                      <h2>适用 AI 工具</h2>
                      <span className="badge badge--muted">共用 AGENTS.md</span>
                    </div>
                    {renderPlatformMatrix(busy || status.installed || interrupted)}
                  </section>

                  <section className="surface-card">
                    <div className="card-header">
                      <h2>规则包组合</h2>
                      {!status.installed && (
                        <button
                          type="button"
                          className="secondary-button btn-compact"
                          onClick={onApplyRecommendation}
                          disabled={busy || interrupted}
                        >
                          <Sparkle size={14} aria-hidden="true" />
                          {APP_COPY.actions.applyRecommendation}
                        </button>
                      )}
                    </div>
                    {renderRulepackMatrix(busy || status.installed || interrupted)}
                  </section>
                </>
              )}

              {mode === "update" && (
                <>
                  <section className="surface-card">
                    <div className="card-header">
                      <h2>已安装状态</h2>
                      {updateCheck && (
                        <span className={`badge ${updateCheck.available ? "badge--brand" : "badge--success"}`}>
                          {updateCheck.rulepacksChanged
                            ? "规则包配置已变更"
                            : updateCheck.targetsChanged
                              ? "适用工具已变更"
                              : updateCheck.available
                                ? `${updateCheck.currentVersion} → ${updateCheck.latestVersion}`
                                : `${updateCheck.currentVersion} · 已是最新`}
                        </span>
                      )}
                    </div>
                    {status.installed ? (
                      <div className="source-row">
                        <span className="mono-inline">{status.sourceLabel ?? "yadan177/ZhiShu"}</span>
                        <span>·</span>
                        <span>已配置 {status.rulepacks.length} 个规则包</span>
                      </div>
                    ) : (
                      <span className="mono-inline">当前项目尚未安装规则</span>
                    )}
                    {status.issues.map((issue) => (
                      <p className="inline-issue" key={`${issue.code}:${issue.message}`}>
                        [{issue.code}] {issue.message}
                      </p>
                    ))}
                  </section>

                  {status.installed && (
                    <>
                      <section className="surface-card">
                        <div className="card-header">
                          <h2>适用 AI 工具（可调整）</h2>
                          <span className="badge badge--muted">共用 AGENTS.md</span>
                        </div>
                        {renderPlatformMatrix(busy || !status.valid || interrupted)}
                      </section>
                      <section className="surface-card">
                        <div className="card-header">
                          <h2>规则包组合（可调整）</h2>
                        </div>
                        {renderRulepackMatrix(busy || !status.valid || interrupted)}
                      </section>
                    </>
                  )}
                </>
              )}

              {mode === "uninstall" && (
                <section className="surface-card">
                  <div className="card-header">
                    <h2>已安装规则</h2>
                  </div>
                  {status.installed ? (
                    <div className="project-card-main">
                      <div className="project-meta-row">
                        <strong>{formatPlatformList(status.targets)}</strong>
                        <span>·</span>
                        <span>{status.version ?? "版本未知"}</span>
                        {status.sourceLabel && (
                          <>
                            <span>·</span>
                            <span className="mono-inline">{status.sourceLabel}</span>
                          </>
                        )}
                      </div>
                      <div className="project-meta-row">
                        {status.rulepacks.map((packId) => (
                          <span className="badge badge--muted" key={packId}>
                            {rulePackDisplayName(packId)}
                          </span>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <span className="mono-inline">当前项目尚未安装规则</span>
                  )}
                  {status.issues.map((issue) => (
                    <p className="inline-issue" key={`${issue.code}:${issue.message}`}>
                      [{issue.code}] {issue.message}
                    </p>
                  ))}
                </section>
              )}

              {error && (
                <div className="feedback-error" role="alert">
                  <WarningCircle size={17} style={{ flex: "none", marginTop: 1 }} />
                  <span>{error}</span>
                </div>
              )}
              {notice && (
                <div className="feedback-notice" role="status">
                  <CheckCircle size={17} style={{ flex: "none" }} />
                  <span>{notice}</span>
                </div>
              )}
              {unavailable && (
                <div className="feedback-error" role="alert">
                  请在桌面应用中打开此页面。
                </div>
              )}
            </div>

            <footer className="workspace-footer">
              <div className="workspace-footer-summary">
                {mode !== "uninstall" ? (
                  <>
                    <span>已选 {countRuleInstallSelections(selectedRulepacks)} 项</span>
                    {implicitDeps.size > 0 && <span className="badge badge--brand">+{implicitDeps.size} 自动依赖</span>}
                    <span>·</span>
                    <span>{selectedTargets.length} 个平台</span>
                  </>
                ) : (
                  <span>保留 {status.overridesPath ?? ".agent-rules/overrides.md"} 及项目本地文件</span>
                )}
              </div>
              <div className="workspace-footer-actions">
                {mode === "update" && updateCheck?.available && (
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={onCheckUpdate}
                    disabled={updateDisabled}
                  >
                    {APP_COPY.actions.recheckUpdate}
                  </button>
                )}
                <button
                  type="button"
                  className={mode === "uninstall" ? "danger-button" : "primary-button"}
                  onClick={handlePrimary}
                  disabled={primaryDisabled}
                >
                  {primaryLabel}
                </button>
              </div>
            </footer>
          </>
        )}
      </section>
    </div>
  );
}
