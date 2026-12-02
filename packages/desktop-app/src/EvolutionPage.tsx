import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowClockwise,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle,
  Copy,
  FileArrowUp,
  GitPullRequest,
  MagnifyingGlass,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import { formatErrorMessage, type DesktopApi, type EvolutionProposal, type Improvement, type ImprovementReview } from "./types";

export const CAPTURE_PROMPT = `把刚才已经验证的规范或避坑经验，沉淀到智枢规则进化收件箱，并提交改进 PR。
围绕现有规则与 Skill，说明“现有规定、哪里不足、怎样完善、具体怎样修改”，写清适用范围和判断依据，去掉业务隐私、绝对路径和凭据。
读取智枢规则库 yadan177/ZhiShu 最新 main，在隔离副本中核对同主题的规则、Skill、入口索引和说明文档，形成已经写好的实际增量；problem 写明现有条文、不足和完善方案，evidence 保留条文对照、明确需求或验证结果。归并旧记录时保留原有分析，不能只写记录编号、已写入或回流状态。不要只交建议，不要改当前业务项目的受管规则。
把同一个主题的相关修改放进一个 JSON 改进包：title、problem、evidence[{sourceLabel,summary,url?}]、changes[{targetPath,targetKind,operation,anchorHeading,beforeSnippet?,afterSnippet?,targetBaseDigest?}]。targetKind 为 rule 或 skill；operation 为 add-item、update-item、deprecate-item；片段必须来自最新原文，摘要为 sha256: 加完整文件 SHA-256。互不相关的主题分别提交。
运行 zhishu evolve propose --from-json <改进包.json> --submit-pr。只有命令返回成功才说已进入队列，并告诉我改进包 ID；智枢客户端打开后创建初稿 PR，再由独立 AI 审核补齐关联内容、执行检查并更新同一个 PR。没有 CLI、认证或证据不足时如实报告，不要伪造 PR 或通过结论。不要自动合并 main、发布或更新项目版本。`;

const STATUS: Record<Improvement["status"], string> = {
  draft: "待提交",
  queued: "排队中",
  preparing: "准备初稿",
  reviewing: "AI 审核中",
  checking: "自动检查中",
  "needs-input": "需要处理",
  ready: "待你审阅",
  merged: "已合并",
  closed: "已关闭",
};

const AREA = { rules: "规则", skills: "技能", indexes: "入口与索引", docs: "说明文档" } as const;
const running = (item: Improvement) => ["preparing", "reviewing", "checking"].includes(item.status);
const badge = (item: Improvement) =>
  item.status === "needs-input"
    ? "badge--warning"
    : item.status === "ready" || item.status === "merged"
      ? "badge--success"
      : running(item)
        ? "badge--brand"
        : "badge--muted";

const PIPELINE_STAGES = [
  { key: "intake", label: "初稿入队" },
  { key: "prepare", label: "准备初稿 PR" },
  { key: "review", label: "AI 双阶段审核" },
  { key: "check", label: "4 项自动检查" },
  { key: "finish", label: "人工审阅合并" },
] as const;

export function pipelineStageIndex(item: Improvement): number {
  switch (item.status) {
    case "draft":
    case "queued":
      return 0;
    case "preparing":
      return 1;
    case "reviewing":
      return 2;
    case "checking":
      return 3;
    case "ready":
    case "merged":
    case "closed":
      return 4;
    case "needs-input":
      if (item.checks?.some((c) => !c.passed)) return 3;
      if (item.review || item.verification) return 2;
      if (item.pr) return 1;
      return 0;
  }
}

function PipelineTrack({ item }: { item: Improvement }) {
  const activeIdx = pipelineStageIndex(item);
  const blocked = item.status === "needs-input";
  const allDone = item.status === "merged";
  return (
    <ol className="pipeline-track" aria-label="改进包 5 阶段推进状态">
      {PIPELINE_STAGES.map((stage, index) => {
        const done = allDone || index < activeIdx;
        const current = !allDone && index === activeIdx;
        const stateClass = done
          ? "is-done"
          : current
            ? blocked
              ? "is-blocked"
              : "is-current"
            : "is-pending";
        return (
          <li className={`pipeline-step ${stateClass}`} key={stage.key}>
            <span className="pipeline-dot" aria-hidden="true">
              {done ? <Check size={11} weight="bold" /> : index + 1}
            </span>
            <span className="pipeline-label">{stage.label}</span>
          </li>
        );
      })}
    </ol>
  );
}

function ReviewReport({ report, title }: { report?: ImprovementReview; title: string }) {
  if (!report) return null;
  return (
    <section className="improvement-panel">
      <h3>
        {title}
        <span className={`badge ${report.ready ? "badge--success" : "badge--warning"}`}>
          {report.ready ? "建议通过" : "需要处理"}
        </span>
      </h3>
      <p>{report.summary}</p>
      <dl className="improvement-coverage">
        {report.coverage.map((item) => (
          <div key={item.area}>
            <dt>{AREA[item.area]}</dt>
            <dd>
              {item.reason}
              <div className="improvement-paths">
                {item.paths.map((file) => (
                  <code key={file}>{file}</code>
                ))}
              </div>
            </dd>
          </div>
        ))}
      </dl>
      {report.issues.length > 0 && (
        <ul>
          {report.issues.map((issue, i) => (
            <li key={i}>{issue}</li>
          ))}
        </ul>
      )}
      {!!report.risks?.length && (
        <>
          <h4>待人工确认</h4>
          <ul>
            {report.risks.map((risk, i) => (
              <li key={i}>{risk}</li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

function HistoryCard({ item }: { item: EvolutionProposal }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <article className="improvement-card">
      <button
        className="improvement-card-open"
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        <div className="improvement-card-heading">
          <strong>{item.title}</strong>
          <span className="badge badge--muted">
            {item.appliedReceipt ? "已写入本地" : item.status === "rejected" ? "已拒绝" : "旧版记录"}
          </span>
        </div>
        <code>{item.targetPath}</code>
        <span className="improvement-meta">{item.updatedAt.slice(0, 10)}</span>
      </button>
      {expanded && (
        <div className="improvement-history-detail">
          <dl>
            <dt>目标章节</dt>
            <dd>{item.anchorHeading}</dd>
            <dt>依据</dt>
            <dd>{item.evidence.map((e) => e.summary).join("；")}</dd>
            {item.appliedReceipt && (
              <>
                <dt>写入时间</dt>
                <dd>{item.appliedReceipt.appliedAt}</dd>
                <dt>本地文件</dt>
                <dd>
                  <code>{item.appliedReceipt.targetFilePath}</code>
                </dd>
              </>
            )}
          </dl>
          <pre>{item.afterSnippet ?? item.beforeSnippet}</pre>
          {item.rejectionReason && <p>{item.rejectionReason}</p>}
        </div>
      )}
    </article>
  );
}

export function EvolutionPage({
  api,
  onBadgeCountChange,
  onOpenProjects,
  onOpenAssets,
  onBusyChange,
  guideRequest = 0,
}: {
  api?: DesktopApi;
  onBadgeCountChange: (count: number) => void;
  onOpenProjects: () => void;
  onOpenAssets?: () => void;
  onBusyChange?: (busy: boolean) => void;
  guideRequest?: number;
}) {
  const [items, setItems] = useState<Improvement[]>([]);
  const [history, setHistory] = useState<EvolutionProposal[]>([]);
  const [tab, setTab] = useState<"active" | "processed" | "history">("active");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string>();
  const [guide, setGuide] = useState(guideRequest > 0);
  const [guideCopied, setGuideCopied] = useState(false);
  const [reviewer, setReviewer] = useState<{ available: boolean; label: string; detail: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const alive = useRef(true);
  const inFlight = useRef(false);
  const loadSequence = useRef(0);
  const guideDialogRef = useRef<HTMLElement>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const active = items.find((item) => item.id === selected);

  const reload = useCallback(async () => {
    if (!api) {
      setLoading(false);
      return;
    }
    const sequence = ++loadSequence.current;
    const [list, old] = await Promise.all([api.listImprovements(), api.listEvolutionProposals()]);
    if (alive.current && sequence === loadSequence.current) {
      setItems(list);
      setHistory(old.proposals);
      setLoading(false);
      onBadgeCountChange(list.filter((item) => !["merged", "closed"].includes(item.status)).length);
    }
  }, [api, onBadgeCountChange]);

  useEffect(() => {
    alive.current = true;
    const refresh = () => {
      void reload().catch((problem) => {
        if (alive.current) {
          setLoading(false);
          setError(formatErrorMessage(problem));
        }
      });
    };
    refresh();
    void api?.inspectEvolutionReviewer().then((value) => {
      if (alive.current) setReviewer(value);
    }).catch(() => {});
    const unsubscribe = api?.onEvolutionUpdated?.(refresh);
    window.addEventListener("focus", refresh);
    return () => {
      alive.current = false;
      loadSequence.current++;
      unsubscribe?.();
      window.removeEventListener("focus", refresh);
      onBusyChange?.(false);
    };
  }, [api, onBusyChange, reload]);

  useEffect(() => {
    if (!guide) {
      setGuideCopied(false);
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
      return;
    }
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    guideDialogRef.current?.focus({ preventScroll: true });
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
      previous?.focus({ preventScroll: true });
    };
  }, [guide]);

  useEffect(() => {
    if (guideRequest > 0) setGuide(true);
  }, [guideRequest]);

  async function action(work: () => Promise<unknown>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    onBusyChange?.(true);
    setError("");
    setNotice("");
    try {
      await work();
      await reload();
    } catch (problem) {
      if (alive.current) setError(formatErrorMessage(problem));
    } finally {
      inFlight.current = false;
      if (alive.current) {
        setBusy(false);
        onBusyChange?.(false);
      }
    }
  }

  const activeCount = items.filter((i) => !["merged", "closed"].includes(i.status)).length;
  const shown = items.filter(
    (item) =>
      (tab === "processed"
        ? ["merged", "closed"].includes(item.status)
        : !["merged", "closed"].includes(item.status)) &&
      `${item.title} ${item.problem} ${item.id}`.toLowerCase().includes(query.toLowerCase()),
  );
  const oldShown = history.filter((item) =>
    `${item.title} ${item.targetPath}`.toLowerCase().includes(query.toLowerCase()),
  );

  return (
    <div className="workspace-scroll improvement-page">
      <header className="page-header">
        <div className="page-header-left">
          {active && (
            <button
              className="secondary-button btn-compact"
              type="button"
              disabled={busy}
              onClick={() => setSelected(undefined)}
            >
              <ArrowLeft size={15} />
              返回
            </button>
          )}
          <h1>{active ? "改进包审阅" : "组织进化"}</h1>
          <span className="badge badge--brand">智枢规则库</span>
        </div>
        <div className="page-header-actions">
          <button
            className="secondary-button"
            type="button"
            disabled={busy || !api}
            onClick={() => void action(reload)}
          >
            <ArrowClockwise size={15} />
            刷新
          </button>
          <button className="secondary-button" type="button" onClick={() => setGuide(true)}>
            沉淀指引
          </button>
          {!active && (
            <button
              className="primary-button"
              type="button"
              disabled={busy || !api}
              onClick={() =>
                void action(async () => {
                  const imported = await api!.importImprovement();
                  if (imported) {
                    setSelected(imported.item.id);
                    setNotice(imported.duplicate ? "该改进包已在收件箱" : "已导入改进包");
                  }
                })
              }
            >
              <FileArrowUp size={15} />
              导入改进包
            </button>
          )}
        </div>
      </header>

      {error && (
        <div className="feedback-error" role="alert">
          <WarningCircle size={16} />
          {error}
        </div>
      )}
      {notice && (
        <div className="feedback-notice" role="status">
          <CheckCircle size={16} />
          {notice}
        </div>
      )}

      {active ? (
        <>
          <section className="improvement-panel">
            <div className="improvement-detail-heading">
              <div>
                <h2>{active.title}</h2>
                <code>{active.id}</code>
              </div>
              <span className={`badge ${badge(active)}`}>{STATUS[active.status]}</span>
            </div>

            <PipelineTrack item={active} />

            <p>{active.problem}</p>
            <div className="improvement-meta" role="status">
              {active.phase ?? STATUS[active.status]} ·{" "}
              {active.files?.length ?? new Set(active.changes.map((c) => c.targetPath)).size} 个文件
            </div>
            {active.error && (
              <div className="issue-box" role="alert">
                {active.error}
              </div>
            )}
            <div className="improvement-actions">
              {["draft", "needs-input"].includes(active.status) && (
                <button
                  className="primary-button"
                  disabled={busy || !api || items.some(running)}
                  type="button"
                  onClick={() =>
                    void action(() =>
                      api!.startImprovement(active.id, { notes: notes[active.id] ?? active.reviewNotes ?? "" }),
                    )
                  }
                >
                  {active.pr ? "重新审核同一 PR" : "AI 审核并提交 PR"}
                </button>
              )}
              {running(active) && (
                <button
                  className="secondary-button"
                  type="button"
                  disabled={busy || !api}
                  onClick={() => void action(() => api!.cancelImprovement(active.id))}
                >
                  取消审核
                </button>
              )}
              {active.pr && (
                <>
                  <button
                    className="secondary-button"
                    type="button"
                    disabled={busy || !api}
                    onClick={() => void action(() => api!.openContribution(active.pr!.url))}
                  >
                    <GitPullRequest size={15} />
                    查看 PR #{active.pr.number}
                  </button>
                  <button
                    className="secondary-button"
                    type="button"
                    disabled={busy || !api || running(active)}
                    onClick={() => void action(() => api!.refreshImprovement(active.id))}
                  >
                    查询合并与发布
                  </button>
                </>
              )}
            </div>
            {["draft", "needs-input"].includes(active.status) && (
              <div className="improvement-notes">
                <label htmlFor="review-notes">补充整改要求</label>
                <textarea
                  id="review-notes"
                  className="form-input"
                  rows={3}
                  maxLength={6000}
                  value={notes[active.id] ?? active.reviewNotes ?? ""}
                  onChange={(event) =>
                    setNotes((current) => ({ ...current, [active.id]: event.target.value }))
                  }
                />
                {active.workspace && (
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={busy || !api || items.some(running)}
                    onClick={() =>
                      void action(() =>
                        api!.startImprovement(active.id, {
                          notes: notes[active.id] ?? active.reviewNotes ?? "",
                          rebuild: true,
                        }),
                      )
                    }
                  >
                    重新取 main 整理
                  </button>
                )}
              </div>
            )}
          </section>

          <section className="improvement-panel">
            <h3>完善依据</h3>
            {active.evidence.map((e, i) => (
              <div className="improvement-evidence" key={i}>
                <strong>{e.sourceLabel}</strong>
                <p>{e.summary}</p>
                {e.url && <code>{e.url}</code>}
              </div>
            ))}
          </section>

          <ReviewReport title="AI 审核与关联同步" report={active.review} />
          <ReviewReport title="独立复核" report={active.verification} />

          {active.checks && (
            <section className="improvement-panel">
              <h3>自动检查</h3>
              {active.checks.map((check) => (
                <div className="improvement-check" key={check.name}>
                  {check.passed ? <CheckCircle size={18} /> : <WarningCircle size={18} />}
                  <strong>{check.name}</strong>
                  <span className={`badge ${check.passed ? "badge--success" : "badge--warning"}`}>
                    {check.passed ? "通过" : "失败"}
                  </span>
                  <span>{check.detail}</span>
                </div>
              ))}
              <span className="improvement-meta">GitHub CI、人工合并与版本发布另行确认</span>
            </section>
          )}

          <section className="improvement-panel">
            <h3>
              文件变更
              <span className="badge badge--muted">{active.files?.length ?? active.changes.length}</span>
            </h3>
            {active.files
              ? active.files.map((file) => (
                  <details className="improvement-file" key={file.path}>
                    <summary>
                      <code>{file.path}</code>
                      <span>{!file.before ? "新增" : !file.after ? "删除" : "修改"}</span>
                    </summary>
                    <div className="improvement-diff">
                      <div>
                        <h4>修改前</h4>
                        <pre>{file.before || "（新文件）"}</pre>
                      </div>
                      <div>
                        <h4>修改后</h4>
                        <pre>{file.after || "（已删除）"}</pre>
                      </div>
                    </div>
                  </details>
                ))
              : active.changes.map((change, i) => (
                  <details className="improvement-file" key={i}>
                    <summary>
                      <code>{change.targetPath}</code>
                      <span>{change.anchorHeading}</span>
                    </summary>
                    <div className="improvement-diff">
                      <pre>{change.beforeSnippet || "（新增条目）"}</pre>
                      <pre>{change.afterSnippet || "（删除条目）"}</pre>
                    </div>
                  </details>
                ))}
          </section>

          {active.status === "merged" && (
            <section className="improvement-panel">
              <h3>远端发布与本机更新</h3>
              {(["rules", "plugins"] as const)
                .filter(
                  (kind) =>
                    active.changes.some((c) => c.targetPath.startsWith(kind === "rules" ? "rulepacks/" : "plugins/")) ||
                    active.files?.some((f) => f.path.startsWith(kind === "rules" ? "rulepacks/" : "plugins/")),
                )
                .map((kind) => (
                  <div className="improvement-pub-row" key={kind}>
                    <div className="improvement-meta">
                      <strong>{kind === "rules" ? "项目规则" : "岗位插件"}</strong>
                      <span className={`badge ${active.publication?.[kind] ? "badge--success" : "badge--muted"}`}>
                        {active.publication?.[kind]
                          ? `远端已发布 v${active.publication[kind]!.version}`
                          : active.publication?.error
                            ? "查询未完成"
                            : active.publication
                              ? "尚未进入正式版本"
                              : "待查询"}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => (kind === "rules" ? onOpenProjects() : onOpenAssets?.())}
                    >
                      {kind === "rules" ? "前往项目检查更新" : "前往能力中心更新"}
                      <ArrowRight size={14} aria-hidden="true" />
                    </button>
                  </div>
                ))}
              {active.publication?.error && (
                <div className="issue-box" role="alert">
                  {active.publication.error}
                </div>
              )}
              <span className="improvement-meta">远端合并发布与本机更新相互独立，请按需在项目或能力中心审阅更新</span>
            </section>
          )}
        </>
      ) : (
        <>
          <div className="improvement-toolbar">
            <div role="tablist" aria-label="改进包状态" className="improvement-tabs">
              {(
                [
                  ["active", `待处理 ${activeCount}`],
                  ["processed", `已结束 ${items.length - activeCount}`],
                  ["history", `历史记录 ${history.length}`],
                ] as const
              ).map(([key, text]) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={tab === key}
                  tabIndex={tab === key ? 0 : -1}
                  onKeyDown={(event) => {
                    const keys = ["active", "processed", "history"] as const;
                    const index = keys.indexOf(key);
                    const next =
                      event.key === "ArrowRight"
                        ? (index + 1) % 3
                        : event.key === "ArrowLeft"
                          ? (index + 2) % 3
                          : event.key === "Home"
                            ? 0
                            : event.key === "End"
                              ? 2
                              : -1;
                    if (next >= 0) {
                      event.preventDefault();
                      setTab(keys[next]!);
                      const buttons = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>("button");
                      buttons?.[next]?.focus();
                    }
                  }}
                  className={tab === key ? "active" : ""}
                  onClick={() => setTab(key)}
                >
                  {text}
                </button>
              ))}
            </div>
            <label className="improvement-search">
              <MagnifyingGlass size={15} aria-hidden="true" />
              <input
                type="search"
                aria-label="搜索改进包"
                placeholder="搜索改进包"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </label>
          </div>

          {tab !== "history" && (
            <div className="improvement-reviewer surface-card">
              <span className={`badge ${reviewer?.available ? "badge--success" : "badge--warning"}`}>
                {reviewer?.available ? "审核器就绪" : reviewer ? "审核器不可用" : "检测审核器"}
              </span>
              <strong>{reviewer?.label ?? "Codex CLI"}</strong>
              <button
                type="button"
                className="secondary-button btn-compact"
                disabled={busy || !api}
                onClick={() => void action(async () => setReviewer(await api!.inspectEvolutionReviewer()))}
              >
                重新检测
              </button>
            </div>
          )}

          {tab !== "history" && reviewer && !reviewer.available && (
            <div className="feedback-error" role="alert">
              <WarningCircle size={16} />
              {reviewer.detail}
            </div>
          )}

          {loading ? (
            <div className="empty-state" role="status">
              加载中…
            </div>
          ) : (
            <section className="improvement-list" aria-label={tab === "history" ? "历史记录" : "改进包列表"}>
              {tab === "history" ? (
                oldShown.length ? (
                  oldShown.map((item) => <HistoryCard key={item.id} item={item} />)
                ) : (
                  <div className="empty-state">暂无历史记录</div>
                )
              ) : shown.length ? (
                shown.map((item) => (
                  <article className="improvement-card" key={item.id}>
                    <button type="button" className="improvement-card-open" onClick={() => setSelected(item.id)}>
                      <div className="improvement-card-heading">
                        <strong>{item.title}</strong>
                        <span className={`badge ${badge(item)}`}>{STATUS[item.status]}</span>
                      </div>
                      <div className="improvement-meta">
                        {item.files?.length ?? new Set(item.changes.map((c) => c.targetPath)).size} 个文件 ·{" "}
                        {item.pr ? `PR #${item.pr.number}` : "尚未提交 PR"} · {item.createdAt.slice(0, 10)}
                      </div>
                      <span>{item.phase ?? STATUS[item.status]}</span>
                      {item.error && <span className="improvement-error">{item.error}</span>}
                    </button>
                  </article>
                ))
              ) : (
                <div className="empty-state">
                  {query ? "没有匹配的改进包" : tab === "active" ? "暂无待处理改进包" : "暂无已结束改进包"}
                </div>
              )}
            </section>
          )}
        </>
      )}

      {/* M4-S02 · 沉淀指引弹窗 */}
      {guide && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setGuide(false);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") setGuide(false);
            if (event.key === "Tab") {
              const controls = event.currentTarget.querySelectorAll<HTMLElement>("button, textarea");
              const first = controls[0];
              const last = controls[controls.length - 1];
              if (event.shiftKey && (document.activeElement === first || document.activeElement === guideDialogRef.current)) {
                event.preventDefault();
                last?.focus();
              } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first?.focus();
              }
            }
          }}
        >
          <section
            ref={guideDialogRef}
            tabIndex={-1}
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="capture-guide-title"
          >
            <header className="modal-header">
              <div className="tools-list-header-left">
                <h2 id="capture-guide-title">沉淀指引</h2>
                <span className="badge badge--brand">单一事实源提示词</span>
              </div>
              <button className="icon-button" type="button" aria-label="关闭沉淀指引" onClick={() => setGuide(false)}>
                <X size={18} />
              </button>
            </header>
            <div className="modal-body">
              <textarea
                className="form-input capture-prompt"
                readOnly
                aria-label="沉淀提示词"
                value={CAPTURE_PROMPT}
              />
            </div>
            <footer className="modal-actions">
              <button className="secondary-button" type="button" onClick={() => setGuide(false)}>
                返回
              </button>
              <button
                className="primary-button"
                type="button"
                onClick={() => {
                  void navigator.clipboard
                    .writeText(CAPTURE_PROMPT)
                    .then(() => {
                      if (!alive.current) return;
                      setNotice("已复制沉淀提示词");
                      setGuideCopied(true);
                      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
                      copyTimerRef.current = setTimeout(() => {
                        if (alive.current) setGuideCopied(false);
                      }, 2000);
                    })
                    .catch(() => setError("复制失败，请手动选择并复制提示词"));
                }}
              >
                {guideCopied ? (
                  <>
                    <Check size={15} aria-hidden="true" />
                    已复制提示词
                  </>
                ) : (
                  <>
                    <Copy size={15} aria-hidden="true" />
                    复制提示词
                  </>
                )}
              </button>
            </footer>
          </section>
        </div>
      )}
    </div>
  );
}
