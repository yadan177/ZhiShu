import { THEME_OPTIONS, type ThemeMode } from "./theme";
import type { ActiveView, OfficialDocMetadata, RegisteredProject } from "./types";

export const MAIN_MODULES = [
  { view: "overview", label: "总览" },
  { view: "projects", label: "项目" },
  { view: "assets", label: "能力" },
  { view: "tools", label: "终端" },
  { view: "evolution", label: "进化" },
] as const;
export type CommandAction =
  | { kind: "view"; view: ActiveView }
  | { kind: "project"; root: string }
  | { kind: "doc"; slug: string }
  | { kind: "theme"; mode: ThemeMode }
  | { kind: "check-update" | "guide" };
export interface CommandItem {
  id: string;
  label: string;
  group: string;
  detail?: string;
  keywords?: string;
  action: CommandAction;
}

export function buildCommandItems(projects: RegisteredProject[], documents: OfficialDocMetadata[]): CommandItem[] {
  return [
    ...MAIN_MODULES.map((item): CommandItem => ({ id: `view:${item.view}`, label: item.label, group: "主模块", action: { kind: "view", view: item.view } })),
    ...projects.map((item): CommandItem => ({ id: `project:${item.root}`, label: item.root.split(/[\\/]/).filter(Boolean).at(-1) ?? item.root, group: "项目", detail: item.root, action: { kind: "project", root: item.root } })),
    ...documents.map((item): CommandItem => ({ id: `doc:${item.slug}`, label: item.title, group: "产品文档", detail: item.summary, keywords: `${item.slug} ${item.keywords.join(" ")}`, action: { kind: "doc", slug: item.slug } })),
    { id: "action:docs", label: "打开产品文档中心", group: "快捷操作", action: { kind: "view", view: "docs" } },
    ...THEME_OPTIONS.map((item): CommandItem => ({ id: `theme:${item.value}`, label: `切换外观：${item.label}`, keywords: `主题 theme ${item.value}`, group: "快捷操作", action: { kind: "theme", mode: item.value } })),
    { id: "action:update", label: "检查软件版本", group: "快捷操作", action: { kind: "check-update" } },
    { id: "action:guide", label: "打开沉淀指引", group: "快捷操作", action: { kind: "guide" } },
  ];
}

/** 多词 AND 过滤；全文命中的文档即使摘要未含关键词也保留。排序稳定，键盘选择不依赖异步顺序。 */
export function filterCommands(items: CommandItem[], query: string, matchedDocSlugs: readonly string[] = []): CommandItem[] {
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return items;
  const matched = new Set(matchedDocSlugs);
  return items.filter((item) => {
    if (item.action.kind === "doc" && matched.has(item.action.slug)) return true;
    const text = `${item.label} ${item.group} ${item.detail ?? ""} ${item.keywords ?? ""}`.toLocaleLowerCase();
    return terms.every((term) => text.includes(term));
  });
}

export function nextCommandIndex(current: number, key: string, count: number): number {
  if (!count) return -1;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return (current + (key === "ArrowUp" ? -1 : 1) + count) % count;
}
