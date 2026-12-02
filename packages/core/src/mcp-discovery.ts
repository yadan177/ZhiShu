import { constants } from "node:fs";
import { lstat, open, readdir } from "node:fs/promises";
import path from "node:path";
import { assertAssetDirectory } from "./user-assets.js";
import { FEISHU_MCP_PRESET, type McpReceipt, type McpServerDefinition, type McpToolId } from "./mcp.js";

export interface ExternalMcpRecord {
  id: string;
  toolId: McpToolId;
  source: "config" | "host-plugin";
  sourcePath: string;
  pluginId?: string;
  transport: "stdio" | "streamable-http";
  managed: boolean;
  readonly: true;
  /** 保留全部命中，宿主插件中的同款服务据此阻断重复下发。 */
  matches: Array<{ definitionId: string; matchType: "same-id" | "fingerprint" }>;
  matchType?: "same-id" | "fingerprint";
  matchedDefinitionId?: string;
  envKeys: string[];
  headerKeys: string[];
}

export interface McpDiscoveryResult {
  servers: ExternalMcpRecord[];
  issues: Array<{ toolId: McpToolId; sourcePath: string; message: string }>;
}

export interface McpDiscoveryOptions {
  userHome: string;
  codexHome?: string;
  toolId?: McpToolId;
  catalog?: readonly McpServerDefinition[];
  managed?: readonly Pick<McpReceipt, "toolId" | "id">[];
  antigravityConfigPaths?: readonly string[];
  antigravityPluginsRoot?: string;
}

const object = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const PLUGIN_MCP_FILENAMES = new Set([".mcp.json", "mcp.json", "mcp_config.json"]);

/** 限量读取并校验全部祖先目录，不执行配置或插件入口。 */
async function readConfig(file: string): Promise<string | undefined> {
  await assertAssetDirectory(path.dirname(file));
  const info = await lstat(file).catch((error: NodeJS.ErrnoException) => { if (error.code === "ENOENT") return undefined; throw error; });
  if (!info) return undefined;
  if (!info.isFile() || info.isSymbolicLink() || info.size > 2 * 1024 * 1024) throw new Error("配置不是普通文件或超过读取上限");
  const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const data = await handle.readFile();
    if (data.length > 2 * 1024 * 1024) throw new Error("配置超过读取上限");
    return data.toString("utf8");
  } finally { await handle.close(); }
}

function normalizedUrl(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  try {
    const url = new URL(value);
    if (!["https:", "http:"].includes(url.protocol)) return undefined;
    // 移除凭据参数，保留租户等路由参数并规范排序，避免把不同租户误判为同一端点。
    for (const key of new Set(url.searchParams.keys())) if (/(secret|token|password|credential|auth|api[_-]?key)/i.test(key)) url.searchParams.delete(key);
    url.searchParams.sort();
    return `${url.origin}${url.pathname.replace(/\/+$/, "")}${url.search}`;
  } catch { return undefined; }
}

function fingerprintMatches(entry: Record<string, unknown>, definition: McpServerDefinition): boolean {
  const endpoint = normalizedUrl(entry.url ?? entry.serverUrl);
  if (endpoint && endpoint === normalizedUrl(definition.url)) return true;
  const tokens = [entry.command, ...(Array.isArray(entry.args) ? entry.args : [])].filter((item): item is string => typeof item === "string");
  return (definition.fingerprints ?? []).some((fingerprint) => {
    const url = normalizedUrl(fingerprint);
    if (url) return url === endpoint;
    // 精确匹配包名及可选版本，避免把凭据中的子串误判为服务指纹。
    return tokens.some((token) => token === fingerprint || token.startsWith(`${fingerprint}@`) || path.basename(token) === fingerprint);
  });
}

function tomlValue(value: string): unknown {
  const trimmed = value.trim();
  if (trimmed.startsWith('"')) {
    const match = /^"(?:\\.|[^"\\])*"/.exec(trimmed);
    if (match) { try { return JSON.parse(match[0]); } catch { return undefined; } }
  }
  if (trimmed.startsWith("'")) return /^'([^']*)'/.exec(trimmed)?.[1];
  if (trimmed.startsWith("[")) {
    const tokens = trimmed.match(/"(?:\\.|[^"\\])*"|'[^']*'/g) ?? [];
    return tokens.map((token) => tomlValue(token));
  }
  return undefined;
}

/** 仅解析 MCP 表所需的 TOML 子集；解析失败返回诊断，不尝试执行配置。 */
function codexEntries(text: string): Map<string, Record<string, unknown>> {
  const result = new Map<string, Record<string, unknown>>();
  let current: Record<string, unknown> | undefined;
  let sub: string | undefined;
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const table = /^\s*\[\s*mcp_servers\s*\.\s*("(?:\\.|[^"\\])*"|'[^']*'|[A-Za-z0-9_-]+)\s*(?:\.\s*(env|http_headers|env_http_headers))?\s*\]\s*(?:#.*)?$/.exec(line);
    if (table?.[1]) {
      const id = /^["']/.test(table[1]) ? tomlValue(table[1]) : table[1];
      if (typeof id !== "string") throw new Error("MCP 表标识无法解析");
      current = result.get(id) ?? {};
      result.set(id, current);
      sub = table[2];
      continue;
    }
    if (/^\s*\[/.test(line)) { current = undefined; sub = undefined; continue; }
    if (!current) continue;
    const assignment = /^\s*("(?:\\.|[^"\\])*"|'[^']*'|[A-Za-z0-9_-]+)\s*=\s*(.*)$/.exec(line);
    if (!assignment?.[1] || assignment[2] === undefined) continue;
    const key = /^["']/.test(assignment[1]) ? tomlValue(assignment[1]) : assignment[1];
    if (typeof key !== "string" || ["__proto__", "constructor", "prototype"].includes(key)) continue;
    let value = assignment[2];
    if (value.trim().startsWith("[")) {
      while (!value.includes("]") && i + 1 < lines.length) value += `\n${lines[++i]}`;
    }
    if (sub) {
      // 凭据表只保留参数名，不保留参数值。
      const existing = current[sub];
      const values: Record<string, unknown> = object(existing) ? existing : {};
      values[key] = true;
      current[sub] = values;
    } else if (["command", "args", "url"].includes(key)) {
      current[key] = tomlValue(value);
    }
  }
  return result;
}

/** 双源只读探测；原始 command、args、env 与 headers 不越过此输出边界。 */
export async function discoverExternalMcps(options: McpDiscoveryOptions): Promise<McpDiscoveryResult> {
  if (options.toolId !== undefined && options.toolId !== "codex" && options.toolId !== "antigravity") throw new Error("MCP 目标工具无效");
  const result: McpDiscoveryResult = { servers: [], issues: [] };
  const catalog = [...(options.catalog ?? [])];
  const presetIndex = catalog.findIndex((item) => item.id === FEISHU_MCP_PRESET.id);
  const legacyPreset = catalog[presetIndex];
  if (legacyPreset) catalog[presetIndex] = { ...legacyPreset, fingerprints: [...new Set([...(FEISHU_MCP_PRESET.fingerprints ?? []), ...(legacyPreset.fingerprints ?? [])])] };
  else catalog.push(FEISHU_MCP_PRESET);
  const managed = new Set((options.managed ?? []).map((item) => `${item.toolId}:${item.id}`));
  const add = (toolId: McpToolId, file: string, entries: Record<string, unknown> | Map<string, Record<string, unknown>>, pluginId?: string): void => {
    for (const [id, raw] of entries instanceof Map ? entries : Object.entries(entries)) {
      if (!object(raw)) continue;
      if (raw.type === "sse" || raw.transport === "sse") continue;
      const matches = catalog.flatMap<ExternalMcpRecord["matches"][number]>((definition) => id === definition.id
        ? [{ definitionId: definition.id, matchType: "same-id" as const }]
        : fingerprintMatches(raw, definition) ? [{ definitionId: definition.id, matchType: "fingerprint" as const }] : []);
      matches.sort((a, b) => Number(b.matchType === "same-id") - Number(a.matchType === "same-id"));
      result.servers.push({
        id, toolId, source: pluginId ? "host-plugin" : "config", sourcePath: file,
        ...(pluginId ? { pluginId } : {}), transport: typeof (raw.url ?? raw.serverUrl) === "string" ? "streamable-http" : "stdio",
        managed: !pluginId && managed.has(`${toolId}:${id}`), readonly: true, matches,
        ...(matches[0] ? { matchType: matches[0].matchType, matchedDefinitionId: matches[0].definitionId } : {}),
        envKeys: object(raw.env) ? Object.keys(raw.env).sort() : [],
        headerKeys: [...new Set([...(object(raw.headers) ? Object.keys(raw.headers) : []), ...(object(raw.http_headers) ? Object.keys(raw.http_headers) : []), ...(object(raw.env_http_headers) ? Object.keys(raw.env_http_headers) : [])])].sort(),
      });
    }
  };
  const scan = async (toolId: McpToolId, file: string, pluginId?: string): Promise<void> => {
    try {
      const text = await readConfig(file);
      if (text === undefined) return;
      if (toolId === "codex") { add(toolId, file, codexEntries(text)); return; }
      const parsed: unknown = JSON.parse(text);
      if (!object(parsed)) throw new Error("配置根节点无效");
      if (object(parsed.mcpServers)) add(toolId, file, parsed.mcpServers, pluginId);
      if (pluginId && typeof parsed.mcpServers === "string") {
        const referenced = path.resolve(path.dirname(file), parsed.mcpServers);
        const relative = path.relative(path.dirname(file), referenced);
        if (relative.startsWith("..") || path.isAbsolute(relative)) throw new Error("插件 MCP 清单路径越界");
        if (referenced !== file && !PLUGIN_MCP_FILENAMES.has(path.basename(referenced))) throw new Error("插件 MCP 清单仅支持 .mcp.json / mcp.json / mcp_config.json");
        if (referenced !== file) await scan(toolId, referenced, pluginId);
      }
    } catch {
      // 解析器或系统错误可能包含配置片段，只返回固定诊断文案。
      result.issues.push({ toolId, sourcePath: file, message: "已有 MCP 配置不可安全读取或解析；未执行任何命令" });
    }
  };
  if (!options.toolId || options.toolId === "codex") await scan("codex", path.join(options.codexHome ?? path.join(options.userHome, ".codex"), "config.toml"));
  if (!options.toolId || options.toolId === "antigravity") {
    for (const file of new Set(options.antigravityConfigPaths ?? [path.join(options.userHome, ".gemini/config/mcp_config.json"), path.join(options.userHome, ".gemini/antigravity/mcp_config.json")])) await scan("antigravity", file);
    const plugins = options.antigravityPluginsRoot ?? path.join(options.userHome, ".gemini/config/plugins");
    try {
      await assertAssetDirectory(plugins);
      const entries = await readdir(plugins, { withFileTypes: true });
      for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
        if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
        for (const name of ["plugin.json", "mcp_config.json", ".mcp.json", "mcp.json"]) await scan("antigravity", path.join(plugins, entry.name, name), entry.name);
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") result.issues.push({ toolId: "antigravity", sourcePath: plugins, message: "宿主插件目录不可安全读取" });
    }
  }
  // 同一宿主插件可能同时附带 mcp_config.json 与 mcp.json / .mcp.json 声明，按插件与服务 ID 去重，保留首个有效来源。
  const deduped = new Map<string, ExternalMcpRecord>();
  for (const item of result.servers) {
    const key = item.source === "host-plugin" && item.pluginId
      ? `${item.toolId}:host-plugin:${item.pluginId}:${item.id}`
      : `${item.toolId}:${item.sourcePath}:${item.id}`;
    if (!deduped.has(key)) deduped.set(key, item);
  }
  result.servers = [...deduped.values()];
  return result;
}
