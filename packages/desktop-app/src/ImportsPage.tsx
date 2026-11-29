import { useEffect, useRef, useState } from "react";
import { ArrowLeft, DownloadSimple, WarningCircle } from "@phosphor-icons/react";
import { AssetGlyph, IconTile, glyphForAsset } from "./BrandIcons";
import { formatErrorMessage, type DesktopApi, type PluginSource } from "./types";

export function ImportsPage({ api, onBack, onInstall, onBusyChange }: {
  api?: DesktopApi; onBack: () => void; onInstall: (key: string) => void; onBusyChange?: (busy: boolean) => void;
}) {
  const [imports, setImports] = useState<PluginSource[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    void api?.listPluginImports().then((items) => { if (mounted.current) setImports(items.filter((item) => !item.preset)); })
      .catch((problem) => { if (mounted.current) setError(formatErrorMessage(problem)); });
    return () => { mounted.current = false; onBusyChange?.(false); };
  }, [api, onBusyChange]);
  async function exportItem(key: string) {
    if (!api || inFlight.current) return;
    inFlight.current = true; setBusy(true); onBusyChange?.(true); setError(""); setNotice("");
    try { const result = await api.exportTraeWorkSkill(key); if (mounted.current && result) setNotice(`已导出：${result.path}`); }
    catch (problem) { if (mounted.current) setError(formatErrorMessage(problem)); }
    finally { inFlight.current = false; if (mounted.current) { setBusy(false); onBusyChange?.(false); } }
  }
  return <div className="workspace-scroll">
    <header className="page-header"><div className="page-header-left"><button type="button" className="secondary-button" disabled={busy} onClick={onBack}><ArrowLeft size={15} />返回插件与技能</button><h1>本地导入</h1><span className="badge badge--muted">{imports.length}</span></div></header>
    {error && <div className="feedback-error" role="alert"><WarningCircle size={16} />{error}</div>}
    {notice && <div className="feedback-notice" role="status">{notice}</div>}
    <section className="asset-grid" aria-label="导入记录">
      {!imports.length && <div className="empty-state">暂无导入记录</div>}
      {imports.map((item) => <article key={item.key} className="asset-card"><div className="asset-card-header"><IconTile size="md"><AssetGlyph kind={glyphForAsset(item.title, item.kind)} size={24} /></IconTile><strong>{item.name}</strong><span className="badge badge--muted">{item.version}</span></div><div className="asset-card-meta">{item.files.length} 文件 · {item.skills.length} 技能 · {item.license ?? "未声明许可"}</div><div className="card-actions"><button type="button" className="primary-button" disabled={busy} onClick={() => onInstall(item.key)}>去安装</button>{item.delivery === "traework-skill" && <button type="button" className="secondary-button" disabled={busy || !api} onClick={() => void exportItem(item.key)}><DownloadSimple size={15} />导出技能包</button>}</div></article>)}
    </section>
  </div>;
}
