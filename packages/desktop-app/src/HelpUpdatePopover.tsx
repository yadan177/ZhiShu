import { useEffect, useRef, useState } from "react";
import { ArrowClockwise, ArrowSquareOut, BookOpen, Copy, FileText, GitDiff } from "@phosphor-icons/react";
import type { DocsApi } from "./docs-data";
import { useOverlay } from "./overlay";
import { formatErrorMessage, type SoftwareUpdateState } from "./types";

interface HelpUpdatePopoverProps {
  api?: DocsApi;
  softwareState?: SoftwareUpdateState;
  softwareBusy: boolean;
  softwareLabel: string;
  hasSoftwareUpdate: boolean;
  softwareError?: string;
  unavailable: boolean;
  onAction: () => void;
  onCheck: () => void;
  onCancelDownload: () => void;
  onBrowserDownload: () => void;
  onDocs: () => void;
  onGuide: () => void;
  onClose: () => void;
}

export function HelpUpdatePopover(props: HelpUpdatePopoverProps) {
  const { api, softwareState: state, onClose } = props;
  const dialog = useRef<HTMLElement>(null);
  const [indexPath, setIndexPath] = useState("");
  const [showIndex, setShowIndex] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  useOverlay(dialog, onClose);
  useEffect(() => {
    let cancelled = false;
    if (api) void api.listDocs().then((result) => { if (!cancelled) setIndexPath(result.aiIndexPath); }).catch((problem) => { if (!cancelled) setError(formatErrorMessage(problem)); });
    return () => { cancelled = true; };
  }, [api]);
  const pending = props.softwareBusy || ["checking", "downloading", "verifying", "installing"].includes(state?.phase ?? "");
  const percent = Math.max(0, Math.min(100, Number.isFinite(state?.percent) ? state!.percent! : 0));
  return <div className="shell-popover-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="shell-popover help-popover" ref={dialog} role="dialog" aria-modal="true" aria-label="帮助与软件更新" tabIndex={-1}>
      <div className="help-update"><header><h2>软件更新</h2><span className="version-tag">v{state?.currentVersion ?? "—"}</span></header>
        {state?.availableVersion && props.hasSoftwareUpdate && <div className="help-update-version"><span className="badge badge--brand">v{state.availableVersion}</span><span>国内优先通道</span></div>}
        {state?.phase === "current" && <span className="badge badge--success">已是最新版本</span>}
        {(state?.phase === "downloading" || state?.phase === "verifying") && <div className="help-download"><div className="version-progress" role="progressbar" aria-label="软件下载进度" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}><div className="version-progress-fill" style={{ width: `${percent}%` }} /></div><span>{state.phase === "verifying" ? "校验中…" : `${percent.toFixed(0)}%`}</span></div>}
        <div className="help-update-actions"><button type="button" className="primary-button" disabled={props.unavailable || pending} onClick={props.onAction}><ArrowClockwise size={15} />{props.softwareLabel}</button>
          {props.hasSoftwareUpdate && !["checking", "downloading", "verifying", "installing"].includes(state?.phase ?? "") && <button className="text-button" type="button" disabled={props.softwareBusy || props.unavailable} onClick={props.onCheck}>检查软件版本</button>}
          {state?.phase === "downloading" && <button className="text-button" type="button" onClick={props.onCancelDownload}>取消下载</button>}
        </div>
        {(props.softwareError || state?.phase === "error") && <div className="inline-issue" role="alert">{props.softwareError || state?.message || "检查软件版本失败，请重试"}</div>}
        {state?.message && state.phase !== "error" && <div className="help-update-message" role="status">{state.message}</div>}
        {state?.phase === "error" && state.availableVersion && <button className="text-button" type="button" onClick={props.onBrowserDownload}><ArrowSquareOut size={14} />浏览器下载</button>}
      </div>
      <div className="help-links"><button type="button" onClick={props.onDocs}><BookOpen size={18} />内置产品文档中心</button><button type="button" aria-expanded={showIndex} onClick={() => setShowIndex(!showIndex)}><FileText size={18} />AI 智能体文档索引</button>
        {showIndex && <div className="help-ai-index"><code>{indexPath || "~/.zhishu/docs/llms.txt"}</code><button className="text-button" type="button" disabled={!indexPath} onClick={() => {
          setError(""); void navigator.clipboard.writeText(indexPath).then(() => setCopied(true)).catch(() => setError("复制失败，请手动选择并复制路径"));
        }}><Copy size={14} />{copied ? "已复制路径" : "复制路径"}</button>{copied && <span className="sr-only" role="status">索引路径已复制</span>}</div>}
        <button type="button" onClick={props.onGuide}><GitDiff size={18} />经验沉淀提示词指引</button>
        {error && <span className="inline-issue" role="alert">{error}</span>}
      </div>
      <footer><span>规则基线 v2.2.0 · yadan177/ZhiShu</span><button className="text-button" type="button" onClick={onClose}>收起</button></footer>
    </section>
  </div>;
}
