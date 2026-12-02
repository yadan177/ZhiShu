import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowClockwise, Check, CheckCircle, ShieldCheck, WarningCircle, X } from "@phosphor-icons/react";
import { useOverlay } from "./overlay";
import type {
  AssetIde,
  BatchPluginUpdateItem,
  BatchPluginUpdatePlan,
  BatchPluginUpdateResult,
} from "./types";

const TOOL_LABELS: Record<AssetIde, string> = {
  codex: "OpenAI Codex",
  antigravity: "Antigravity",
  traework: "TRAE / TraeWork",
  generic: "通用标准目录",
};

interface BatchPluginUpdateModalProps {
  plan: BatchPluginUpdatePlan;
  scopeLabel: string;
  applying: boolean;
  result?: BatchPluginUpdateResult;
  error?: string;
  onApply: (items: BatchPluginUpdateItem[]) => void;
  onRetryFailed: (items: BatchPluginUpdateItem[]) => void;
  onClose: () => void;
  onOpenTools?: () => void;
}

export function BatchPluginUpdateModal({
  plan,
  scopeLabel,
  applying,
  result,
  error,
  onApply,
  onRetryFailed,
  onClose,
  onOpenTools,
}: BatchPluginUpdateModalProps) {
  const [selectedPluginIds, setSelectedPluginIds] = useState<string[]>(() =>
    plan.candidates.map((candidate) => candidate.pluginId),
  );
  const [activePluginId, setActivePluginId] = useState<string>(plan.candidates[0]?.pluginId ?? "");
  const dialog = useRef<HTMLElement>(null);

  useOverlay(dialog, () => {
    if (!applying) onClose();
  });

  useEffect(() => {
    setSelectedPluginIds(plan.candidates.map((candidate) => candidate.pluginId));
    setActivePluginId(plan.candidates[0]?.pluginId ?? "");
  }, [plan]);

  const selectedCandidates = useMemo(
    () => plan.candidates.filter((item) => selectedPluginIds.includes(item.pluginId)),
    [plan.candidates, selectedPluginIds],
  );

  const selectedItems = useMemo<BatchPluginUpdateItem[]>(
    () =>
      selectedCandidates.flatMap((candidate) =>
        candidate.targets.map((target) => ({ pluginId: candidate.pluginId, toolId: target.toolId })),
      ),
    [selectedCandidates],
  );

  const activeCandidate =
    plan.candidates.find((item) => item.pluginId === activePluginId) ?? plan.candidates[0];

  function togglePlugin(pluginId: string): void {
    if (applying) return;
    setSelectedPluginIds((current) =>
      current.includes(pluginId) ? current.filter((id) => id !== pluginId) : [...current, pluginId],
    );
  }

  const failedItems = useMemo<BatchPluginUpdateItem[]>(
    () => result?.failed.map((item) => ({ pluginId: item.pluginId, toolId: item.toolId })) ?? [],
    [result],
  );

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !applying) onClose();
      }}
    >
      <section
        className="modal batch-update-modal"
        role="dialog"
        aria-modal="true"
        aria-label={result ? "批量更新执行结果" : "插件批量一键更新审查"}
        ref={dialog}
        tabIndex={-1}
      >
        <header className="modal-header">
          <div className="tools-list-header-left">
            <h2>{result ? "批量更新结果" : "插件一键更新审查"}</h2>
            <span className="badge badge--brand">{scopeLabel}</span>
            {!result && (
              <span className="badge badge--muted">
                {selectedCandidates.length} 套插件 · {selectedItems.length} 处终端目标
              </span>
            )}
          </div>
          <button
            type="button"
            className="icon-button"
            aria-label="关闭"
            disabled={applying}
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </header>

        <div className="modal-body">
          {error && (
            <div className="feedback-error" role="alert" style={{ marginTop: 0 }}>
              <WarningCircle size={17} style={{ flex: "none" }} />
              <span>{error}</span>
            </div>
          )}

          {result ? (
            /* G-S02 · 批量执行结果与部分失败重试 */
            <div className="batch-result-stack">
              <div className="batch-result-summary">
                <span className="badge badge--success">成功 {result.succeeded.length}</span>
                {result.failed.length > 0 && (
                  <span className="badge badge--danger">失败 {result.failed.length}</span>
                )}
                {result.skippedDrifted.length > 0 && (
                  <span className="badge badge--warning">跳过漂移 {result.skippedDrifted.length}</span>
                )}
              </div>

              {result.succeeded.length > 0 && (
                <section className="batch-result-group">
                  <h3>已完成更新</h3>
                  <div className="batch-result-list">
                    {result.succeeded.map((item) => (
                      <div className="batch-result-row is-success" key={`ok:${item.pluginId}:${item.toolId}`}>
                        <CheckCircle size={16} aria-hidden="true" />
                        <strong>{item.title}</strong>
                        <span className="badge badge--muted">{TOOL_LABELS[item.toolId]}</span>
                        <span className="mono-inline">
                          v{item.fromVersion} → v{item.toVersion}
                        </span>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {result.failed.length > 0 && (
                <section className="batch-result-group">
                  <h3>写入失败（已回滚该目标，成功项已保留）</h3>
                  <div className="batch-result-list">
                    {result.failed.map((item) => (
                      <div className="batch-result-row is-danger" key={`fail:${item.pluginId}:${item.toolId}`}>
                        <WarningCircle size={16} aria-hidden="true" />
                        <div className="batch-result-row-body">
                          <div className="asset-card-meta">
                            <strong>{item.title}</strong>
                            <span className="badge badge--muted">{TOOL_LABELS[item.toolId]}</span>
                            <span className="badge badge--danger">{item.code}</span>
                          </div>
                          <span>{item.reason}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {result.skippedDrifted.length > 0 && (
                <section className="batch-result-group">
                  <h3>已跳过（检测到本地漂移，未覆写）</h3>
                  <div className="batch-result-list">
                    {result.skippedDrifted.map((item) => (
                      <div className="batch-result-row is-warning" key={`skip:${item.pluginId}:${item.toolId}`}>
                        <WarningCircle size={16} aria-hidden="true" />
                        <div className="batch-result-row-body">
                          <div className="asset-card-meta">
                            <strong>{item.title}</strong>
                            <span className="badge badge--muted">{TOOL_LABELS[item.toolId]}</span>
                          </div>
                          <span>{item.reason}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </div>
          ) : (
            /* M2-S04 · 批量审查队列 + 漂移阻断警示 + 右侧差异摘要 */
            <div className="batch-review-layout">
              <div className="batch-review-left">
                <div className="batch-section-head">
                  <h3>待更新官方岗位插件</h3>
                  <span className="mono-inline">仅含无漂移目标</span>
                </div>

                {plan.candidates.length === 0 ? (
                  <div className="empty-state">
                    <span>没有可直接一键更新的无漂移官方插件</span>
                  </div>
                ) : (
                  <div className="batch-queue-list">
                    {plan.candidates.map((candidate) => {
                      const checked = selectedPluginIds.includes(candidate.pluginId);
                      const isActive = activeCandidate?.pluginId === candidate.pluginId;
                      return (
                        <div
                          key={candidate.pluginId}
                          className={`batch-queue-item${isActive ? " active" : ""}`}
                        >
                          <button
                            type="button"
                            role="checkbox"
                            aria-checked={checked}
                            aria-label={`选择更新 ${candidate.title}`}
                            className="batch-queue-check"
                            disabled={applying}
                            onClick={() => togglePlugin(candidate.pluginId)}
                          >
                            <span className={`check-box${checked ? " checked" : ""}`} aria-hidden="true">
                              {checked && <Check size={11} weight="bold" />}
                            </span>
                          </button>
                          <button
                            type="button"
                            className="batch-queue-main"
                            onClick={() => setActivePluginId(candidate.pluginId)}
                          >
                            <div className="batch-queue-title">
                              <strong>{candidate.title}</strong>
                              <span className="badge badge--brand">
                                v{candidate.fromVersion} → v{candidate.toVersion}
                              </span>
                            </div>
                            <div className="batch-queue-meta">
                              {candidate.targets.map((target) => (
                                <span className="badge badge--muted" key={target.toolId}>
                                  {TOOL_LABELS[target.toolId]}
                                </span>
                              ))}
                              <span className="mono-inline">
                                +{candidate.summary.added} / ~{candidate.summary.modified} / -{candidate.summary.removed}
                              </span>
                            </div>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}

                {plan.skippedDrifted.length > 0 && (
                  <div className="batch-drifted-box" role="alert">
                    <div className="batch-drifted-head">
                      <WarningCircle size={16} aria-hidden="true" />
                      <strong>已自动跳过 {plan.skippedDrifted.length} 项本地漂移目标</strong>
                    </div>
                    <ul>
                      {plan.skippedDrifted.map((item) => (
                        <li key={`${item.pluginId}:${item.toolId}`}>
                          <strong>{item.title}</strong>（{TOOL_LABELS[item.toolId]}）：{item.reason}
                        </li>
                      ))}
                    </ul>
                    {onOpenTools && (
                      <button
                        type="button"
                        className="text-button"
                        disabled={applying}
                        onClick={() => {
                          onClose();
                          onOpenTools();
                        }}
                      >
                        前往 AI 终端单独执行「覆盖修复」
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="batch-review-right">
                {activeCandidate ? (
                  <>
                    <div className="batch-section-head">
                      <h3>{activeCandidate.title} · 差异摘要</h3>
                      <span className="badge badge--success">
                        <ShieldCheck size={12} aria-hidden="true" />
                        按目标独立原子写入
                      </span>
                    </div>
                    <div className="batch-targets-detail">
                      {activeCandidate.targets.map((target) => (
                        <div className="batch-target-card" key={target.toolId}>
                          <div className="batch-target-head">
                            <strong>{TOOL_LABELS[target.toolId]}</strong>
                            <span className="mono-inline">
                              v{target.fromVersion} → v{target.toVersion} · +{target.summary.added} / ~{target.summary.modified} / -{target.summary.removed}
                            </span>
                          </div>
                          <div className="batch-file-list">
                            {target.changes.slice(0, 12).map((file) => (
                              <div className="batch-file-row" key={file.path}>
                                <span className={`change-action ${file.action}`}>
                                  {file.action === "add" ? "新增" : file.action === "remove" ? "删除" : "修改"}
                                </span>
                                <span className="mono-inline">{file.path}</span>
                              </div>
                            ))}
                            {target.changes.length > 12 && (
                              <span className="mono-inline">其余 {target.changes.length - 12} 个文件变更</span>
                            )}
                          </div>
                          {target.retainedPaths.length > 0 && (
                            <div className="batch-retained">
                              保留未知文件：{target.retainedPaths.slice(0, 4).join("、")}
                              {target.retainedPaths.length > 4 ? ` 等 ${target.retainedPaths.length} 项` : ""}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </>
                ) : (
                  <div className="empty-state">
                    <span>选择左侧插件查看差异明细</span>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        <footer className="modal-actions">
          {result ? (
            <>
              {failedItems.length > 0 && (
                <button
                  type="button"
                  className="secondary-button"
                  disabled={applying}
                  onClick={() => onRetryFailed(failedItems)}
                >
                  <ArrowClockwise size={15} aria-hidden="true" />
                  {applying ? "重试中…" : `重试失败项 (${failedItems.length})`}
                </button>
              )}
              <button
                type="button"
                className="primary-button"
                disabled={applying}
                onClick={onClose}
              >
                完成
              </button>
            </>
          ) : (
            <>
              <span className="batch-footer-hint">
                {selectedCandidates.length === 0
                  ? "请至少勾选 1 套插件"
                  : `将更新 ${selectedCandidates.length} 套插件（${selectedItems.length} 处终端目标）`}
              </span>
              <button
                type="button"
                className="secondary-button"
                disabled={applying}
                onClick={onClose}
              >
                返回
              </button>
              <button
                type="button"
                className="primary-button"
                disabled={applying || selectedItems.length === 0}
                onClick={() => onApply(selectedItems)}
              >
                {applying
                  ? `写入中 (${selectedItems.length})…`
                  : `确认一键更新 (${selectedCandidates.length})`}
              </button>
            </>
          )}
        </footer>
      </section>
    </div>
  );
}
