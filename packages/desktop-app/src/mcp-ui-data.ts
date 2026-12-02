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
