import { useState, type ReactNode } from "react";
import { Check, Copy } from "@phosphor-icons/react";
import { parseInline, resolveDocLink, type MarkdownBlock, type MarkdownInline } from "./markdown";

interface MarkdownContentProps {
  blocks: MarkdownBlock[];
  currentSlug: string;
  allowedSlugs: string[];
  onLink: (slug: string, anchor: string) => void;
}

function CodeBlock({ text, language }: { text: string; language: string }) {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");
  return <div className="docs-code">
    <div className="docs-code-toolbar"><span>{language || "代码"}</span>
      <button className="text-button" type="button" onClick={() => {
        void navigator.clipboard.writeText(text).then(() => setCopyState("copied")).catch(() => setCopyState("error"));
      }}>{copyState === "copied" ? <Check size={14} /> : <Copy size={14} />}{copyState === "copied" ? "已复制" : "复制代码"}</button>
    </div>
    {copyState === "error" && <span className="inline-issue" role="alert">复制失败，请选择代码后复制</span>}
    <pre><code>{text}</code></pre>
  </div>;
}

export function MarkdownContent({ blocks, currentSlug, allowedSlugs, onLink }: MarkdownContentProps) {
  function inlineNodes(tokens: MarkdownInline[]): ReactNode[] {
    return tokens.map((token, i) => {
      switch (token.type) {
        case "text": return token.text;
        case "code": return <code key={i}>{token.text}</code>;
        case "strong": return <strong key={i}>{inlineNodes(token.children)}</strong>;
        case "em": return <em key={i}>{inlineNodes(token.children)}</em>;
        case "link": {
          const target = resolveDocLink(token.href, currentSlug, allowedSlugs);
          return target
            ? <a key={i} href={`#${target.anchor || target.slug}`} onClick={(event) => { event.preventDefault(); onLink(target.slug, target.anchor); }}>{token.label}</a>
            : <span key={i}>{token.label}<code className="docs-link-reference">{token.href}</code></span>;
        }
      }
    });
  }
  const inline = (text: string) => inlineNodes(parseInline(text));
  function render(items: MarkdownBlock[]): ReactNode[] {
    return items.map((block, i) => {
      switch (block.type) {
        case "heading": {
          const Heading = `h${block.level}` as "h1" | "h2" | "h3" | "h4" | "h5" | "h6";
          return <Heading id={`docs-${block.id}`} tabIndex={-1} key={i}>{inline(block.text)}</Heading>;
        }
        case "paragraph": return <p key={i}>{inline(block.text)}</p>;
        case "code": return <CodeBlock key={i} text={block.text} language={block.language} />;
        case "quote": return <blockquote key={i}>{render(block.blocks)}</blockquote>;
        case "list": {
          const items = block.items.map((item, j) => <li key={j}>{render(item)}</li>);
          return block.ordered ? <ol key={i} start={block.start}>{items}</ol> : <ul key={i}>{items}</ul>;
        }
        case "table": return <div className="docs-table" key={i} tabIndex={0} role="region" aria-label="文档表格"><table><thead><tr>{block.headers.map((cell, j) => <th scope="col" key={j}>{inline(cell)}</th>)}</tr></thead><tbody>{block.rows.map((row, j) => <tr key={j}>{row.map((cell, k) => <td key={k}>{inline(cell)}</td>)}</tr>)}</tbody></table></div>;
        case "rule": return <hr key={i} />;
      }
    });
  }
  return <div className="docs-markdown">{render(blocks)}</div>;
}
