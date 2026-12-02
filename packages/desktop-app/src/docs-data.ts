import type { ActiveView, DesktopApi, OfficialDoc } from "./types";

export type DocsApi = Pick<DesktopApi, "listDocs" | "readDoc" | "searchDocs" | "openDocsWindow">;
/** 显式构造最小接口，独立阅读窗不持有任何业务或软件更新方法。 */
export function docsApiFrom(api?: DesktopApi): DocsApi | undefined {
  if (!api) return undefined;
  return {
    listDocs: () => api.listDocs(),
    readDoc: (slug) => api.readDoc(slug),
    searchDocs: (query) => api.searchDocs(query),
    openDocsWindow: (slug) => api.openDocsWindow(slug),
  };
}

export interface DocsDestination { view: ActiveView; assetTab?: "plugins" | "skills" | "mcp"; guide?: boolean }
export function docDestinations(slug: string): Array<DocsDestination & { label: string }> {
  switch (slug.slice(0, 2)) {
    case "02": return [{ view: "assets", assetTab: "plugins", label: "前往能力中心装配插件" }];
    case "03": return [{ view: "assets", assetTab: "mcp", label: "前往能力中心配置 MCP" }];
    case "04": return [{ view: "projects", label: "前往项目管理" }];
    case "05": return [{ view: "evolution", guide: true, label: "打开沉淀指引" }];
    default: return [{ view: "projects", label: "前往项目管理" }, { view: "assets", label: "前往能力中心" }];
  }
}

export function docForAi(doc: OfficialDoc): string {
  return `${doc.markdown.trim()}\n\n---\n本机源路径：${doc.localPath}\n`;
}
