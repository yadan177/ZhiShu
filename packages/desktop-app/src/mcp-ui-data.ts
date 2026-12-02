import type {
  ExternalMcpRecord,
  InstalledMcpRecord,
  McpServerDefinition,
  McpToolId,
  ToolInspection,
} from "./types";

export type McpAuthMode = NonNullable<McpServerDefinition["authMode"]>;
export type McpCredentialMode = NonNullable<McpServerDefinition["credentialMode"]>;

export function isRemoteMcp(server: Pick<McpServerDefinition, "transport">): boolean {
  return server.transport === "streamable-http" || server.transport === "http";
}

export function formatMcpTransport(transport: McpServerDefinition["transport"]): string {
  return transport === "stdio" ? "stdio" : "Streamable HTTP";
}

export function formatShortMcpTransport(transport: McpServerDefinition["transport"]): string {
  return transport === "stdio" ? "stdio" : "HTTP";
}

export function formatCompactPath(rawPath: string): string {
  const unixHome = /^\/(?:Users|home)\/[^/]+(\/.*)?$/.exec(rawPath);
  if (unixHome) return `~${unixHome[1] ?? ""}`;
  const winHome = /^[A-Za-z]:\\Users\\[^\\]+(\\.*)?$/.exec(rawPath);
  if (winHome) return `~${(winHome[1] ?? "").replace(/\\/g, "/")}`;
  const sandboxHome = /\/user-home(\/.*)?$/.exec(rawPath);
  if (sandboxHome) return `~${sandboxHome[1] ?? ""}`;
  return rawPath;
}

export function formatExternalMcpSource(entry: Pick<ExternalMcpRecord, "source" | "pluginId">): string {
  if (entry.source === "host-plugin") {
    return entry.pluginId ? `${entry.pluginId} 插件自带` : "插件自带";
  }
  return "手动配置";
}

export function formatExternalMcpParamSummary(
  entry: Pick<ExternalMcpRecord, "envKeys" | "headerKeys">,
): { label?: string; title?: string } {
  const keys = [...entry.envKeys, ...entry.headerKeys];
  if (keys.length === 0) return {};
  return {
    label: `${keys.length} 项参数`,
    title: keys.join(", "),
  };
}

export interface ExternalMcpToolGroup {
  toolId: McpToolId;
  pathSummary: string;
  items: ExternalMcpRecord[];
}

/** 按终端分组整理外部未纳管 MCP：同类命中排在前面，收敛分组路径，避免每行重复展示绝对路径。 */
export function groupExternalMcpsByTool(servers: readonly ExternalMcpRecord[]): ExternalMcpToolGroup[] {
  const order: McpToolId[] = ["codex", "antigravity"];
  const groups: ExternalMcpToolGroup[] = [];
  for (const toolId of order) {
    const items = servers
      .filter((entry) => entry.toolId === toolId)
      .sort((a, b) => {
        const matchDelta = Number(Boolean(b.matchedDefinitionId)) - Number(Boolean(a.matchedDefinitionId));
        if (matchDelta !== 0) return matchDelta;
        const sourceDelta = Number(b.source === "host-plugin") - Number(a.source === "host-plugin");
        if (sourceDelta !== 0) return sourceDelta;
        return a.id.localeCompare(b.id);
      });
    if (items.length === 0) continue;
    const uniquePaths = [...new Set(items.map((item) => formatCompactPath(item.sourcePath)))];
    const pathSummary = uniquePaths.length === 1
      ? uniquePaths[0]!
      : toolId === "antigravity"
        ? "~/.gemini/config/..."
        : "~/.codex/...";
    groups.push({ toolId, pathSummary, items });
  }
  return groups;
}

export function effectiveMcpAuthMode(server: Pick<McpServerDefinition, "transport" | "authMode" | "envSchema">): McpAuthMode {
  if (server.authMode) return server.authMode;
  if (server.envSchema.length === 0) return "none";
  return server.transport === "stdio" ? "env_secret" : "http_header";
}

export function formatMcpAuthMode(authMode: McpAuthMode): string {
  switch (authMode) {
    case "none": return "免认证";
    case "env_secret": return "本机密钥";
    case "http_header": return "Header / Bearer";
    case "oauth_host": return "宿主 IDE OAuth";
  }
}

export interface ExternalMatchForTool {
  record: ExternalMcpRecord;
  matchType: "same-id" | "fingerprint";
  isHostPlugin: boolean;
}

/** 找出某终端上已存在的同款未纳管 MCP（优先返回宿主插件自带只读来源，用于阻断重复下发）。 */
export function findExternalMatchForTool(
  serverId: string,
  toolId: McpToolId,
  externalServers: readonly ExternalMcpRecord[],
): ExternalMatchForTool | undefined {
  const hits = externalServers
    .filter((entry) => !entry.managed && entry.toolId === toolId)
    .map((entry) => {
      const match = entry.matches.find((m) => m.definitionId === serverId);
      return match ? { record: entry, matchType: match.matchType, isHostPlugin: entry.source === "host-plugin" } : undefined;
    })
    .filter((item): item is ExternalMatchForTool => Boolean(item));
  return hits.find((item) => item.isHostPlugin) ?? hits[0];
}

/** 打开 MCP 抽屉时，优先选择未冲突且未被宿主插件自带/外部重复占用的可用终端。 */
export function pickDefaultMcpTool(
  serverId: string,
  installed: readonly InstalledMcpRecord[],
  externalServers: readonly ExternalMcpRecord[],
  tools: readonly ToolInspection[],
): McpToolId {
  const candidates: McpToolId[] = ["antigravity", "codex"];
  const managedTool = installed.find((rec) => rec.id === serverId)?.toolId;
  if (managedTool) return managedTool;
  const cleanAvailable = candidates.find(
    (toolId) =>
      tools.some((t) => t.id === toolId && t.available) &&
      !findExternalMatchForTool(serverId, toolId, externalServers),
  );
  if (cleanAvailable) return cleanAvailable;
  const nonHostPlugin = candidates.find(
    (toolId) => !findExternalMatchForTool(serverId, toolId, externalServers)?.isHostPlugin,
  );
  return nonHostPlugin ?? "antigravity";
}

export function defaultEnvValuesForMode(
  server: McpServerDefinition,
  credentialMode: McpCredentialMode,
): Record<string, string> {
  return Object.fromEntries(
    server.envSchema.map((field) => [
      field.key,
      credentialMode === "env_ref" && /^[A-Z][A-Z0-9_]{0,63}$/.test(field.key) ? field.key : "",
    ]),
  );
}
