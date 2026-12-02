import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, ArrowSquareOut, Check, Copy, MagnifyingGlass } from "@phosphor-icons/react";
import { docDestinations, docForAi, type DocsApi, type DocsDestination } from "./docs-data";
import { MarkdownContent } from "./MarkdownContent";
import { parseMarkdown } from "./markdown";
import { formatErrorMessage, type DocSearchHit, type DocsListResult, type OfficialDoc } from "./types";

interface DocsCenterPageProps {
  api?: DocsApi;
  detached?: boolean;
  initialSlug?: string;
  onReturn?: () => void;
  onNavigate?: (destination: DocsDestination) => void;
  onSlugChange?: (slug: string) => void;
}
const SYNC_LABEL = { "not-synced": "未同步", synced: "已同步", blocked: "已阻断", error: "同步失败" } as const;

export function DocsCenterPage({ api, detached = false, initialSlug = "", onReturn, onNavigate, onSlugChange }: DocsCenterPageProps) {
  const [catalog, setCatalog] = useState<DocsListResult>();
  const [slug, setSlug] = useState(initialSlug);
  const [doc, setDoc] = useState<OfficialDoc>();
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<DocSearchHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [searchError, setSearchError] = useState("");
  const [actionError, setActionError] = useState("");
  const [copied, setCopied] = useState("");
  const [retry, setRetry] = useState(0);
  const [openingWindow, setOpeningWindow] = useState(false);
  const [anchor, setAnchor] = useState("");
  const article = useRef<HTMLElement>(null);
  const currentSlug = useRef(slug);
  currentSlug.current = slug;
  const openInFlight = useRef(false);
  const blocks = useMemo(() => parseMarkdown(doc?.markdown ?? ""), [doc?.markdown]);
  const headings = blocks.filter((block) => block.type === "heading" && block.level > 1);

  useEffect(() => { if (initialSlug && initialSlug !== currentSlug.current) { setSlug(initialSlug); setAnchor(""); } }, [initialSlug]);
  useEffect(() => {
    if (!api) { setLoading(false); setError("请在桌面应用中读取内置文档"); return; }
    let cancelled = false;
    setError("");
    void api.listDocs().then((result) => {
      if (cancelled) return;
      setCatalog(result);
      setSlug((current) => current || result.documents[0]?.slug || "");
      if (!result.documents.length) { setLoading(false); setError("没有可用的内置文档"); }
    }).catch((problem) => { if (!cancelled) { setLoading(false); setError(formatErrorMessage(problem)); } });
    return () => { cancelled = true; };
  }, [api, retry]);

  useEffect(() => {
    if (!api || !slug) return;
    let cancelled = false;
    setLoading(true); setError(""); setDoc(undefined); setCopied("");
    void api.readDoc(slug).then((result) => {
      if (!cancelled) { setDoc(result); setLoading(false); }
    }).catch((problem) => { if (!cancelled) { setError(formatErrorMessage(problem)); setLoading(false); } });
    return () => { cancelled = true; };
  }, [api, slug, retry]);

  useEffect(() => {
    let cancelled = false;
    setSearchError(""); setHits([]);
    if (!api || !query.trim()) { setSearching(false); return; }
    setSearching(true);
    const timer = window.setTimeout(() => {
      void api.searchDocs(query.trim()).then((result) => { if (!cancelled) { setHits(result); setSearching(false); } })
        .catch((problem) => { if (!cancelled) { setSearchError(formatErrorMessage(problem)); setSearching(false); } });
    }, 150);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [api, query, retry]);

  useEffect(() => {
    if (!doc) return;
    const target = anchor ? document.getElementById(`docs-${anchor}`) : null;
    if (target && article.current?.contains(target)) { target.scrollIntoView({ block: "start" }); target.focus({ preventScroll: true }); }
    else article.current?.scrollTo({ top: 0 });
  }, [doc, anchor]);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(""), 2500);
    return () => window.clearTimeout(timer);
  }, [copied]);

  function choose(next: string, nextAnchor = "") {
    setSlug(next); setAnchor(nextAnchor); setActionError(""); onSlugChange?.(next);
  }
  async function copy(text: string, label: string) {
    setActionError("");
    try { await navigator.clipboard.writeText(text); setCopied(label); }
    catch { setActionError("复制失败，请手动选择并复制"); }
  }
  async function openWindow() {
    if (!api || !doc || openInFlight.current) return;
    openInFlight.current = true; setOpeningWindow(true); setActionError("");
    try { await api.openDocsWindow(doc.slug); }
    catch (problem) { setActionError(formatErrorMessage(problem)); }
    finally { openInFlight.current = false; setOpeningWindow(false); }
  }

  const hasQuery = Boolean(query.trim());
  return <div className={`docs-center${detached ? " docs-center--detached" : ""}`}>
    <aside className="docs-sidebar" aria-label="产品文档目录">
      <header className="docs-sidebar-title"><h1>产品文档</h1><span className="badge badge--muted">离线内置</span></header>
      <label className="docs-search"><MagnifyingGlass size={16} aria-hidden="true" /><input type="search" aria-label="全文搜索产品文档" placeholder="搜索文档" maxLength={300} value={query} onChange={(event) => setQuery(event.target.value)} /></label>
      <nav className="docs-toc" aria-label={hasQuery ? "文档搜索结果" : "官方手册"} aria-busy={searching}>
        {hasQuery ? <>
          {searching && <span className="docs-status" role="status">搜索中…</span>}
          {searchError && <div className="inline-issue" role="alert">{searchError}<button type="button" className="text-button" onClick={() => setRetry((value) => value + 1)}>重试</button></div>}
          {!searching && !searchError && !hits.length && <span className="docs-status" role="status">没有匹配的章节</span>}
          {hits.map((hit) => <button type="button" className={`docs-toc-item${slug === hit.document.slug ? " active" : ""}`} aria-current={slug === hit.document.slug ? "page" : undefined} key={hit.document.slug} onClick={() => choose(hit.document.slug)}><strong>{hit.document.title}</strong><small>{hit.snippet}</small></button>)}
        </> : catalog?.documents.map((item) => <div key={item.slug}>
          <button type="button" className={`docs-toc-item${slug === item.slug ? " active" : ""}`} aria-current={slug === item.slug ? "page" : undefined} onClick={() => choose(item.slug)}>{item.slug.slice(0, 2)} · {item.title}</button>
          {slug === item.slug && !loading && headings.map((heading) => heading.type === "heading" && <button type="button" className="docs-toc-heading" key={heading.id} onClick={() => choose(slug, heading.id)}>{heading.text}</button>)}
        </div>)}
      </nav>
      <div className="docs-ai-index"><div><strong>AI 智能体可读索引</strong>{catalog && <span className={`badge ${catalog.sync.status === "synced" ? "badge--success" : "badge--warning"}`}>{SYNC_LABEL[catalog.sync.status]}</span>}</div>
        <code>{catalog?.aiIndexPath ?? "~/.zhishu/docs/llms.txt"}</code>
        {catalog?.sync.message && <span className="inline-issue" role="status">{catalog.sync.message}</span>}
        <button className="text-button" type="button" disabled={!catalog} onClick={() => void copy(catalog!.aiIndexPath, "path")}><Copy size={14} />{copied === "path" ? "已复制路径" : "复制路径"}</button>
      </div>
    </aside>
    <section className="docs-reader" aria-label="文档阅读区">
      <header className="docs-reader-toolbar"><div className="docs-breadcrumb" title={doc?.title}>官方产品文档{doc && ` / ${doc.title}`}</div><span className="badge badge--brand">人 &amp; AI 同源</span>
        <div className="docs-reader-actions"><button className="secondary-button" type="button" disabled={!doc || loading} onClick={() => doc && void copy(docForAi(doc), "ai")}>{copied === "ai" ? <Check size={15} /> : <Copy size={15} />}{copied === "ai" ? "已复制" : "复制给 AI"}</button>
          {!detached && <><button className="secondary-button" type="button" disabled={!doc || openingWindow} onClick={() => void openWindow()}><ArrowSquareOut size={15} />{openingWindow ? "打开中…" : "弹出独立窗口"}</button><button className="secondary-button" type="button" onClick={onReturn}><ArrowLeft size={15} />返回工作台</button></>}
        </div>
      </header>
      {copied && <div className="docs-feedback" role="status">{copied === "path" ? "索引路径已复制" : "已复制给 AI"}</div>}
      {actionError && <div className="feedback-error" role="alert">{actionError}</div>}
      <article className="docs-article" ref={article} aria-busy={loading}>
        {loading ? <div className="docs-status" role="status">加载文档…</div> : error ? <div className="docs-load-error" role="alert"><span>{error}</span><button type="button" className="secondary-button" onClick={() => setRetry((value) => value + 1)}>重试</button></div> : doc && <div className="docs-paper"><div className="docs-source">源路径：<code>{doc.localPath}</code></div><MarkdownContent key={doc.slug} blocks={blocks} currentSlug={doc.slug} allowedSlugs={catalog?.documents.map((item) => item.slug) ?? [doc.slug]} onLink={choose} /></div>}
      </article>
      {!detached && doc && !loading && <footer className="docs-jump"><span className="badge badge--muted">应用内直达</span>{docDestinations(doc.slug).map((destination) => <button type="button" className="text-button" key={destination.label} onClick={() => onNavigate?.(destination)}>{destination.label}<ArrowRight size={15} /></button>)}</footer>}
    </section>
  </div>;
}
