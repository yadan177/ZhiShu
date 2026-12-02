/** 仅产生结构化数据；HTML、图片、任意 URL 均不成为可执行 DOM。 */
export type MarkdownInline =
  | { type: "text" | "code"; text: string }
  | { type: "strong" | "em"; children: MarkdownInline[] }
  | { type: "link"; label: string; href: string };
export type MarkdownBlock =
  | { type: "heading"; level: number; text: string; id: string }
  | { type: "paragraph"; text: string }
  | { type: "code"; language: string; text: string }
  | { type: "quote"; blocks: MarkdownBlock[] }
  | { type: "list"; ordered: boolean; start: number; items: MarkdownBlock[][] }
  | { type: "table"; headers: string[]; rows: string[][] }
  | { type: "rule" };

export function parseInline(text: string, depth = 0): MarkdownInline[] {
  if (depth > 8) return [{ type: "text", text }];
  const result: MarkdownInline[] = [];
  const pattern = /\\([\\`*_[\]{}()#!|>])|(`+)([\s\S]*?)\2(?!`)|\[([^\]\n]+)\]\(([^\s)]+)\)|\*\*([^*]+)\*\*|__([^_]+)__|\*([^*]+)\*|_([^_]+)_/g;
  let offset = 0;
  for (const match of text.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > offset) result.push({ type: "text", text: text.slice(offset, index) });
    if (match[1]) result.push({ type: "text", text: match[1] });
    else if (match[2]) result.push({ type: "code", text: match[3] ?? "" });
    else if (match[4]) result.push({ type: "link", label: match[4], href: match[5] ?? "" });
    else if (match[6] || match[7]) result.push({ type: "strong", children: parseInline(match[6] ?? match[7], depth + 1) });
    else result.push({ type: "em", children: parseInline(match[8] ?? match[9] ?? "", depth + 1) });
    offset = index + match[0].length;
  }
  if (offset < text.length) result.push({ type: "text", text: text.slice(offset) });
  return result;
}

export function headingId(text: string): string {
  return text.toLocaleLowerCase().replace(/[`*_]/g, "").replace(/[^\p{L}\p{N}\s-]/gu, "").trim().replace(/\s/g, "-") || "section";
}

export function splitTableRow(line: string): string[] {
  const cells: string[] = [];
  let cell = "", fence = 0;
  const value = line.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "");
  for (let i = 0; i < value.length; i++) {
    const char = value[i];
    if (char === "\\" && i + 1 < value.length) { cell += char + value[++i]; continue; }
    if (char === "`") {
      const ticks = /^`+/.exec(value.slice(i))![0];
      if (!fence) fence = ticks.length;
      else if (fence === ticks.length) fence = 0;
      cell += ticks; i += ticks.length - 1; continue;
    }
    if (char === "|" && !fence) { cells.push(cell.trim()); cell = ""; }
    else cell += char;
  }
  cells.push(cell.trim());
  return cells;
}

const listMatch = (line: string) => /^(\s*)(?:([-+*])|(\d+)[.)])\s+(.+)$/.exec(line);
const isTableSeparator = (line: string) => splitTableRow(line).every((cell) => /^:?-{3,}:?$/.test(cell));

export function parseMarkdown(markdown: string, depth = 0, headingCounts = new Map<string, number>()): MarkdownBlock[] {
  if (depth > 16) return [{ type: "paragraph", text: markdown }];
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const blocks: MarkdownBlock[] = [];
  let i = 0;
  const startsBlock = (index: number) => /^(?:\s*$|#{1,6}\s|\s*```|\s*~~~|\s*>|\s*(?:[-+*]|\d+[.)])\s|\s*(?:---+|\*\*\*+)\s*$)/.test(lines[index] ?? "") || Boolean(lines[index]?.includes("|") && lines[index + 1] && isTableSeparator(lines[index + 1]));
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    const fence = /^\s*(`{3,}|~{3,})([^\s]*)\s*$/.exec(line);
    if (fence) {
      const text: string[] = []; i++;
      while (i < lines.length && !new RegExp(`^\\s*${fence[1][0]}{${fence[1].length},}\\s*$`).test(lines[i])) text.push(lines[i++]);
      if (i < lines.length) i++;
      blocks.push({ type: "code", language: fence[2], text: text.join("\n") }); continue;
    }
    const heading = /^(#{1,6})\s+(.+?)(?:\s+#+)?$/.exec(line);
    if (heading) {
      const base = headingId(heading[2]), count = headingCounts.get(base) ?? 0;
      headingCounts.set(base, count + 1);
      blocks.push({ type: "heading", level: heading[1].length, text: heading[2], id: count ? `${base}-${count}` : base }); i++; continue;
    }
    if (/^\s*(?:---+|\*\*\*+)\s*$/.test(line)) { blocks.push({ type: "rule" }); i++; continue; }
    if (/^\s*>/.test(line)) {
      const quoted: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) quoted.push(lines[i++].replace(/^\s*>\s?/, ""));
      blocks.push({ type: "quote", blocks: parseMarkdown(quoted.join("\n"), depth + 1, headingCounts) }); continue;
    }
    if (line.includes("|") && lines[i + 1] && isTableSeparator(lines[i + 1])) {
      const headers = splitTableRow(line), rows: string[][] = []; i += 2;
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
        const cells = splitTableRow(lines[i++]); rows.push(headers.map((_, col) => cells[col] ?? ""));
      }
      blocks.push({ type: "table", headers, rows }); continue;
    }
    const first = listMatch(line);
    if (first) {
      const ordered = Boolean(first[3]), indent = first[1].length, items: MarkdownBlock[][] = [];
      while (i < lines.length) {
        const match = listMatch(lines[i]);
        if (!match || match[1].length !== indent || Boolean(match[3]) !== ordered) break;
        const contentIndent = lines[i].length - match[4].length;
        const item = [match[4]]; i++;
        while (i < lines.length) {
          if (!lines[i].trim()) {
            let next = i + 1; while (next < lines.length && !lines[next].trim()) next++;
            if ((/^\s*/.exec(lines[next] ?? "")![0].length) <= indent) break;
            item.push(""); i++; continue;
          }
          const nextIndent = /^\s*/.exec(lines[i])![0].length;
          if (nextIndent <= indent) break;
          item.push(lines[i].slice(Math.min(contentIndent, nextIndent))); i++;
        }
        items.push(parseMarkdown(item.join("\n"), depth + 1, headingCounts));
      }
      blocks.push({ type: "list", ordered, start: Number(first[3] ?? 1), items }); continue;
    }
    const paragraph = [line]; i++;
    while (i < lines.length && !startsBlock(i)) paragraph.push(lines[i++]);
    blocks.push({ type: "paragraph", text: paragraph.join("\n") });
  }
  return blocks;
}

/** 只允许已列入目录的相对文档或本文锚点，不将链接变成文件/网络导航。 */
export function resolveDocLink(href: string, currentSlug: string, allowedSlugs: readonly string[]): { slug: string; anchor: string } | undefined {
  let decoded: string;
  try { decoded = decodeURIComponent(href); } catch { return undefined; }
  if (/[\x00-\x20\x7f\\:?]/.test(decoded) || decoded.startsWith("//")) return undefined;
  const [file, anchor = "", ...extra] = decoded.split("#");
  if (extra.length) return undefined;
  const slug = file ? file.replace(/^\.\//, "").replace(/\.md$/i, "") : currentSlug;
  if (slug.includes("/") || !allowedSlugs.includes(slug)) return undefined;
  return { slug, anchor };
}
