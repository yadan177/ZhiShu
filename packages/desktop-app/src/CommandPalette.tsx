import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowBendDownLeft, MagnifyingGlass } from "@phosphor-icons/react";
import { buildCommandItems, filterCommands, nextCommandIndex, type CommandAction } from "./command-data";
import type { DocsApi } from "./docs-data";
import { useOverlay } from "./overlay";
import { formatErrorMessage, type DocSearchHit, type OfficialDocMetadata, type RegisteredProject } from "./types";

interface CommandPaletteProps {
  projects: RegisteredProject[];
  api?: DocsApi;
  onClose: () => void;
  onExecute: (action: CommandAction) => void;
}

export function CommandPalette({ projects, api, onClose, onExecute }: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [documents, setDocuments] = useState<OfficialDocMetadata[]>([]);
  const [hits, setHits] = useState<DocSearchHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const dialog = useRef<HTMLElement>(null);
  const executing = useRef(false);
  useOverlay(dialog, onClose);

  useEffect(() => {
    let cancelled = false;
    if (api) void api.listDocs().then((result) => { if (!cancelled) setDocuments(result.documents); })
      .catch((problem) => { if (!cancelled) setError(formatErrorMessage(problem)); });
    return () => { cancelled = true; };
  }, [api]);
  useEffect(() => {
    let cancelled = false;
    setHits([]); setError("");
    if (!api || !query.trim()) { setLoading(false); return; }
    setLoading(true);
    const timer = window.setTimeout(() => {
      void api.searchDocs(query.trim()).then((result) => { if (!cancelled) { setHits(result); setLoading(false); } })
        .catch((problem) => { if (!cancelled) { setError(formatErrorMessage(problem)); setLoading(false); } });
    }, 150);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [api, query]);

  const items = useMemo(() => {
    const catalog = new Map(documents.map((doc) => [doc.slug, doc]));
    hits.forEach((hit) => catalog.set(hit.document.slug, hit.document));
    return filterCommands(buildCommandItems(projects, [...catalog.values()]), query, hits.map((hit) => hit.document.slug));
  }, [projects, documents, hits, query]);
  const index = Math.max(0, items.findIndex((item) => item.id === selectedId));
  useEffect(() => { dialog.current?.querySelector(`[data-command-index="${index}"]`)?.scrollIntoView({ block: "nearest" }); }, [index, items]);
  function execute(action?: CommandAction) {
    if (!action || executing.current) return;
    executing.current = true;
    onClose(); onExecute(action);
  }

  return <div className="modal-backdrop command-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="command-palette" role="dialog" aria-modal="true" aria-label="全局命令面板" ref={dialog} tabIndex={-1}>
      <div className="command-search"><MagnifyingGlass size={20} aria-hidden="true" /><input autoFocus role="combobox" aria-label="搜索模块、项目与产品文档" aria-autocomplete="list" aria-expanded="true" aria-controls="global-command-results" aria-activedescendant={items.length ? `global-command-${index}` : undefined} placeholder="搜索模块、项目、文档或操作" maxLength={300} value={query} onChange={(event) => { setQuery(event.target.value); setSelectedId(""); }} onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) {
          event.preventDefault(); const next = nextCommandIndex(index, event.key, items.length); setSelectedId(items[next]?.id ?? "");
        } else if (event.key === "Enter") { event.preventDefault(); execute(items[index]?.action); }
      }} /><button className="command-escape" type="button" onClick={onClose} aria-label="关闭命令面板">Esc</button></div>
      <div className="command-results" role="listbox" id="global-command-results" aria-label="命令搜索结果" aria-busy={loading}>
        {items.map((item, i) => <div key={item.id}>
          {items[i - 1]?.group !== item.group && <div className="command-group" role="presentation">{item.group}</div>}
          <div role="option" id={`global-command-${i}`} aria-selected={i === index} data-command-index={i} className={`command-option${i === index ? " active" : ""}`} onMouseMove={() => setSelectedId(item.id)} onClick={() => execute(item.action)}><span><strong>{item.label}</strong>{item.detail && <small>{item.detail}</small>}</span>{i === index && <ArrowBendDownLeft size={16} aria-hidden="true" />}</div>
        </div>)}
        {!items.length && <div className="docs-status" role="status">{loading ? "搜索文档…" : "没有匹配的结果"}</div>}
      </div>
      <footer className="command-footer"><span>↑ ↓ 选择</span><span>Enter 执行</span>{loading && <span role="status">搜索文档…</span>}{error && <span className="inline-issue" role="alert">文档搜索：{error}</span>}</footer>
    </section>
  </div>;
}
