import { app, BrowserWindow, dialog, ipcMain, Menu, shell, nativeImage } from "electron";
import path from "node:path";
import { lstatSync, mkdirSync, realpathSync, watch, type FSWatcher } from "node:fs";
import { DesktopOperations, STACK_PACKS, inspectProjectRoot, loadLatestSource } from "./operations.ts";
import type { InstallRequest, PlatformChoice, RuleSourceChoice, StackChoice } from "./operations.ts";
import { ProjectRegistry } from "./project-registry.ts";
import { PluginLibrary } from "./plugin-library.ts";
import { PluginUpdates } from "./plugin-updates.ts";
import type { PluginInspection } from "./plugin-library.ts";
import { AssetOperations, type UserAssetIde } from "./asset-operations.ts";
import { McpOperations } from "./mcp-operations.ts";
import { DocsService } from "./docs-service.ts";
import type { BatchPluginUpdateItem } from "../src/types.ts";
import { RuleLibrary } from "./rule-library.ts";
import { ImprovementLibrary } from "./improvement-library.ts";
import { ImprovementOperations } from "./improvement-operations.ts";
import { checkImprovementPublication } from "./improvement-publication.ts";
import { EvolutionOperations } from "./evolution-operations.ts";
import { ToolInspector } from "./tool-inspector.ts";
import { SoftwareUpdateService } from "./software-update.ts";
import { electronFetch } from "./electron-fetch.ts";
import {
  findLatestRelease,
  loadProjectConfig,
  assertMcpServerDefinition,
  type McpServerDefinition,
  type McpToolId,
} from "../../core/src/index.ts";

const operations = new DesktopOperations(
  (release) => loadLatestSource(release, electronFetch),
  (repo) => findLatestRelease(repo, electronFetch),
);
app.setName("智枢");
let window: BrowserWindow | undefined;
let docsWindow: BrowserWindow | undefined;
let selectedProject: string | undefined;
let activeFileTasks = 0;
let didInitialUpdateCheck = false;
let installingUpdate = false;
let evolutionWatchers: FSWatcher[] = [];
let evolutionNotifyTimer: ReturnType<typeof setTimeout> | undefined;
let registry: ProjectRegistry;
let pluginLibrary: PluginLibrary;
let pluginUpdates: PluginUpdates;
let pluginInspection: PluginInspection | undefined;
let assetOperations: AssetOperations;
let mcpOperations: McpOperations;
let docsService: DocsService;
let toolInspector: ToolInspector;
let ruleLibrary: RuleLibrary;
let evolutionOperations: EvolutionOperations;
let improvementOperations: ImprovementOperations;
let improvementQueueTimer: ReturnType<typeof setInterval> | undefined;
const rawDevProfile = !app.isPackaged ? process.env.ZHISHU_DEV_PROFILE : undefined;
let developmentProfile: string | undefined;
if (rawDevProfile) {
  if (!path.isAbsolute(rawDevProfile)) throw new Error("开发验证目录必须是绝对路径");
  mkdirSync(rawDevProfile, { recursive: true });
  if (lstatSync(rawDevProfile).isSymbolicLink()) throw new Error("开发验证目录本身不能是符号链接");
  // 在 macOS 上将 /tmp 等系统根级软链规范化为 /private/tmp，避免触发资产目录祖先软链拦截。
  developmentProfile = realpathSync(rawDevProfile);
  app.setPath("userData", developmentProfile);
}
const softwareUpdate = new SoftwareUpdateService((state) => {
  if (window && !window.isDestroyed()) window.webContents.send("software-update:state", state);
}, electronFetch);

const VALID_USER_ASSET_ACTIONS = new Set(["install", "update", "uninstall"]);
const VALID_USER_ASSET_IDES = new Set<UserAssetIde>(["codex", "antigravity", "traework", "generic"]);
const MUTATING_CHANNELS = new Set([
  "project:choose",
  "project:forget",
  "project:recover",
  "plugins:import",
  "plugins:check-updates",
  "plugins:export-traework",
  "assets:adopt-legacy",
  "assets:preview",
  "assets:apply",
  "assets:plan-batch-update",
  "assets:apply-batch-update",
  "assets:forget",
  "mcp:save-custom",
  "mcp:remove-custom",
  "mcp:adopt-legacy",
  "mcp:preview",
  "mcp:apply",
  "mcp:forget",
  "mcp:test-connection",
  "improvements:import",
  "improvements:start",
  "improvements:cancel",
  "improvements:refresh",
  "rules:preview-install",
  "rules:apply-install",
  "rules:preview-update",
  "rules:apply-update",
  "rules:preview-uninstall",
  "rules:apply-uninstall",
  "rules:preview-repair",
  "rules:apply-repair",
  "rules:preview-force-uninstall",
  "rules:apply-force-uninstall",
]);

function emitEvolutionUpdated(): void {
  if (evolutionNotifyTimer) clearTimeout(evolutionNotifyTimer);
  evolutionNotifyTimer = setTimeout(() => {
    evolutionNotifyTimer = undefined;
    if (!installingUpdate) void improvementOperations?.drain().catch(() => {});
    if (window && !window.isDestroyed()) {
      window.webContents.send("evolution:updated");
    }
  }, 250);
}

function stopEvolutionWatchers(): void {
  if (evolutionNotifyTimer) {
    clearTimeout(evolutionNotifyTimer);
    evolutionNotifyTimer = undefined;
  }
  for (const watcher of evolutionWatchers) {
    try {
      watcher.close();
    } catch {
      // 忽略关闭 watcher 时的平台差异异常
    }
  }
  evolutionWatchers = [];
}

function startEvolutionWatchers(stateDir: string): void {
  stopEvolutionWatchers();
  const dirs = [stateDir, path.join(stateDir, "proposals"), path.join(stateDir, "improvements")];
  for (const dir of dirs) {
    try {
      mkdirSync(dir, { recursive: true });
      const watcher = watch(dir, () => emitEvolutionUpdated());
      watcher.on("error", () => {});
      evolutionWatchers.push(watcher);
    } catch {
      // 文件监听不可用时仍保留窗口聚焦同步与手动刷新兜底
    }
  }
}

function requireProject(): string {
  if (!selectedProject) throw new Error("请先选择项目文件夹");
  return selectedProject;
}

function requireWindow(): BrowserWindow {
  if (!window || window.isDestroyed()) throw new Error("主窗口尚未就绪");
  return window;
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseMcpEnv(value: unknown): Record<string, string> {
  if (value === undefined) return {};
  if (!isObject(value) || Object.keys(value).length > 100 || Object.entries(value).some(([key, item]) => ["__proto__", "constructor", "prototype"].includes(key) || typeof item !== "string" || item.length > 16_384)) throw new Error("MCP 参数无效");
  return value as Record<string, string>;
}

/** 旧页面仅识别 http；在 IPC 目录输出中保留与新协议等价的兼容别名。 */
function legacyMcpCatalog(items: McpServerDefinition[]): Array<Omit<McpServerDefinition, "transport"> & { transport: "stdio" | "http" }> {
  return items.map((item) => ({ ...item, transport: item.transport === "stdio" ? "stdio" : "http" }));
}

function parseRuleSource(value: unknown): RuleSourceChoice | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("规则源参数无效");
  }
  const source = value as Record<string, unknown>;
  if (source.type === "github") {
    if (source.repository !== undefined && typeof source.repository !== "string") {
      throw new Error("GitHub 规则源仓库参数无效");
    }
    if (source.repository && source.repository !== "yadan177/ZhiShu") throw new Error("客户端仅使用智枢规则库");
    return { type: "github", repository: "yadan177/ZhiShu" };
  }
  throw new Error("不支持的规则源类型");
}

function registerHandlers(): void {
  const guarded = <T extends unknown[]>(channel: string, action: (...args: T) => Promise<unknown>): void => {
    ipcMain.handle(channel, async (event, ...args) => {
      const senderWindow = window && !window.isDestroyed() && event.sender === window.webContents ? window
        : docsWindow && !docsWindow.isDestroyed() && event.sender === docsWindow.webContents ? docsWindow : undefined;
      if (!senderWindow || event.senderFrame !== senderWindow.webContents.mainFrame || (senderWindow === docsWindow && !["docs:list", "docs:read", "docs:search", "docs:open-window"].includes(channel))) {
        throw new Error("请求来源不正确");
      }
      const isMutating = MUTATING_CHANNELS.has(channel);
      if (isMutating && installingUpdate) {
        throw new Error("正在安装软件更新，请等待更新完成后再操作");
      }
      if (isMutating) activeFileTasks++;
      try {
        if (selectedProject && ["rules:check-update", "rules:preview-update", "rules:apply-update", "rules:preview-repair", "rules:apply-repair"].includes(channel)) {
          const config = await loadProjectConfig(selectedProject).catch(() => undefined);
          if (config && (config.source.type !== "github" || config.source.repository !== "yadan177/ZhiShu")) throw new Error("该项目未使用智枢规则库，客户端不修改原配置或规则文件");
        }
        return await action(...args as T);
      }
      finally { if (isMutating) activeFileTasks--; }
    });
  };

  guarded("project:choose", async () => {
    const result = await dialog.showOpenDialog(requireWindow(), {
      title: "选择项目文件夹",
      defaultPath: selectedProject,
      properties: ["openDirectory"],
    });
    if (result.canceled || !result.filePaths[0]) return undefined;
    const status = await operations.inspect(result.filePaths[0]);
    await registry.add(status.root);
    selectedProject = status.root;
    return status;
  });
  guarded("project:list", async () => Promise.all((await registry.list()).map(async (item) => {
    try { return { ...item, status: await inspectProjectRoot(item.root) }; }
    catch (error) { return { ...item, error: error instanceof Error ? error.message : String(error) }; }
  })));
  guarded("project:select", async (root: unknown) => {
    if (typeof root !== "string" || !await registry.contains(root)) throw new Error("项目不在智枢列表中");
    const status = await operations.inspect(root);
    selectedProject = status.root;
    return status;
  });
  guarded("project:forget", async (root: unknown) => {
    if (typeof root !== "string") throw new Error("项目路径无效");
    if (root === selectedProject) {
      await operations.clearPreview();
    }
    await registry.remove(root);
    if (root === selectedProject) selectedProject = undefined;
  });
  guarded("project:inspect", () => operations.inspect(requireProject()));
  guarded("project:recover", async (root?: unknown) => {
    let targetRoot: string;
    if (root === undefined) {
      targetRoot = requireProject();
    } else {
      if (typeof root !== "string" || !await registry.contains(root)) throw new Error("项目不在智枢列表中");
      targetRoot = root;
    }
    const result = await operations.recover(targetRoot);
    selectedProject = result.status.root;
    return result;
  });
  guarded("plugins:list", () => pluginLibrary.list());
  guarded("plugins:check-updates", (force?: unknown) => {
    if (force !== undefined && typeof force !== "boolean") throw new Error("插件更新参数无效");
    return pluginUpdates.check(force === true);
  });
  guarded("plugins:read-skill", (key: unknown, skillSlug: unknown) => {
    if (typeof key !== "string" || !key || typeof skillSlug !== "string" || !skillSlug) {
      throw new Error("技能读取参数无效");
    }
    return pluginLibrary.readSkill(key, skillSlug);
  });
  guarded("plugins:inspect", async () => {
    pluginInspection = undefined;
    const result = await dialog.showOpenDialog(requireWindow(), { title: "选择插件或技能文件夹", buttonLabel: "选择文件夹", properties: ["openDirectory", "noResolveAliases"] });
    if (result.canceled || !result.filePaths[0]) return undefined;
    pluginInspection = await pluginLibrary.inspect(result.filePaths[0]);
    return pluginInspection;
  });
  guarded("plugins:import", async () => {
    if (!pluginInspection) throw new Error("请先检查源插件");
    const result = await pluginLibrary.import(pluginInspection.sourceRoot, pluginInspection.sourceDigest);
    pluginInspection = undefined;
    return result;
  });
  guarded("plugins:export-traework", async (key: unknown) => {
    if (typeof key !== "string") throw new Error("导入标识无效");
    const result = await dialog.showSaveDialog(requireWindow(), { title: "导出 TraeWork 技能包", defaultPath: path.join(app.getPath("downloads"), "toolbox-product-design.zip"), filters: [{ name: "Skill 包", extensions: ["zip"] }] });
    if (result.canceled || !result.filePath) return undefined;
    return pluginLibrary.exportTraeWork(key, result.filePath);
  });
  guarded("assets:list", () => assetOperations.list());
  guarded("assets:plan-batch-update", (options?: unknown) => {
    if (options !== undefined && (!isObject(options) || Object.keys(options).some((key) => key !== "toolId") || (options.toolId !== undefined && !VALID_USER_ASSET_IDES.has(options.toolId as UserAssetIde)))) throw new Error("批量更新参数无效");
    return assetOperations.planBatchPluginUpdate(options as { toolId?: UserAssetIde } | undefined);
  });
  guarded("assets:apply-batch-update", (items: unknown) => {
    if (!Array.isArray(items) || !items.length || items.length > 100 || items.some((item) => !isObject(item) || typeof item.pluginId !== "string" || !VALID_USER_ASSET_IDES.has(item.toolId as UserAssetIde) || Object.keys(item).some((key) => !["pluginId", "toolId"].includes(key)))) throw new Error("批量更新项无效");
    return assetOperations.applyBatchPluginUpdate(items as BatchPluginUpdateItem[]);
  });
  guarded("assets:inspect-legacy", () => assetOperations.inspectLegacy());
  guarded("assets:adopt-legacy", (keys?: unknown) => {
    if (keys !== undefined && !isStringArray(keys)) {
      throw new Error("旧版接管参数无效");
    }
    return assetOperations.adoptLegacy(keys);
  });
  guarded("assets:preview", (action: unknown, key: unknown, ide: unknown, id?: unknown, force?: unknown) => {
    if (
      typeof action !== "string" ||
      !VALID_USER_ASSET_ACTIONS.has(action) ||
      typeof key !== "string" ||
      typeof ide !== "string" ||
      !VALID_USER_ASSET_IDES.has(ide as UserAssetIde) ||
      (id !== undefined && typeof id !== "string") ||
      (force !== undefined && typeof force !== "boolean")
    ) {
      throw new Error("资产预览参数无效");
    }
    return assetOperations.preview(
      action as "install" | "update" | "uninstall",
      key,
      ide as UserAssetIde,
      id,
      { force: force === true },
    );
  });
  guarded("assets:apply", (token: unknown) => {
    if (typeof token !== "string" || !token) throw new Error("资产应用令牌无效");
    return assetOperations.apply(token);
  });
  guarded("assets:forget", (ide: unknown, id: unknown) => {
    if (typeof ide !== "string" || !VALID_USER_ASSET_IDES.has(ide as UserAssetIde) || typeof id !== "string" || !id) {
      throw new Error("清除资产记录参数无效");
    }
    return assetOperations.forgetReceipt(ide as UserAssetIde, id);
  });
  guarded("assets:clear-preview", () => assetOperations.clearPreview());
  guarded("tools:inspect", async () => {
    const [assets, mcps] = await Promise.all([assetOperations.list(), mcpOperations.listInstalled()]);
    return toolInspector.inspect(assets, mcps);
  });
  guarded("tools:snapshot", async () => {
    const [assets, mcps, legacyAssets, legacyMcps] = await Promise.all([
      assetOperations.list(),
      mcpOperations.listInstalled(),
      assetOperations.inspectLegacy(),
      mcpOperations.inspectLegacy(),
    ]);
    const tools = await toolInspector.inspect(assets, mcps);
    return { tools, assets, mcps, legacyAssets, legacyMcps };
  });
  guarded("mcp:catalog", async () => legacyMcpCatalog(await mcpOperations.listCatalog()));
  guarded("mcp:discover-external", (options?: unknown) => {
    if (options !== undefined && (!isObject(options) || Object.keys(options).some((key) => key !== "toolId") || (options.toolId !== undefined && options.toolId !== "codex" && options.toolId !== "antigravity"))) throw new Error("MCP 探测参数无效");
    return mcpOperations.discoverExternalMcps(options as { toolId?: McpToolId } | undefined);
  });
  guarded("mcp:check-runtime", (command: unknown) => {
    if (typeof command !== "string" || !command || command.length > 4096) throw new Error("运行时命令无效");
    return mcpOperations.checkStdioRuntime(command);
  });
  guarded("mcp:test-connection", (definition: unknown, envValues?: unknown, options?: unknown) => {
    assertMcpServerDefinition(definition);
    if (options !== undefined && (!isObject(options) || Object.keys(options).some((key) => !["allowSpawn", "timeoutMs"].includes(key)) || (options.allowSpawn !== undefined && typeof options.allowSpawn !== "boolean") || (options.timeoutMs !== undefined && (!Number.isInteger(options.timeoutMs) || Number(options.timeoutMs) < 1 || Number(options.timeoutMs) > 30_000)))) throw new Error("MCP 测试参数无效");
    return mcpOperations.testMcpConnection(definition, parseMcpEnv(envValues), options as { allowSpawn?: boolean; timeoutMs?: number } | undefined);
  });
  guarded("docs:list", () => docsService.list());
  guarded("docs:read", (slug: unknown) => {
    if (typeof slug !== "string") throw new Error("文档标识无效");
    return docsService.read(slug);
  });
  guarded("docs:search", (query: unknown) => {
    if (typeof query !== "string") throw new Error("文档搜索参数无效");
    return docsService.search(query);
  });
  guarded("docs:open-window", async (slug?: unknown) => {
    if (slug !== undefined) {
      if (typeof slug !== "string") throw new Error("文档标识无效");
      await docsService.read(slug);
    }
    await openDocsWindow(slug as string | undefined);
  });
  guarded("mcp:save-custom", (definition: unknown, updateExisting?: unknown) => {
    if (typeof definition !== "object" || definition === null || Array.isArray(definition)) {
      throw new Error("自定义 MCP 定义无效");
    }
    if (updateExisting !== undefined && typeof updateExisting !== "boolean") {
      throw new Error("自定义 MCP 保存选项无效");
    }
    return mcpOperations.saveCustomServer(definition as McpServerDefinition, { updateExisting: updateExisting === true }).then(legacyMcpCatalog);
  });
  guarded("mcp:remove-custom", (id: unknown) => {
    if (typeof id !== "string" || !id) throw new Error("MCP 标识无效");
    return mcpOperations.removeCustomServer(id).then(legacyMcpCatalog);
  });
  guarded("mcp:list", () => mcpOperations.listInstalled());
  guarded("mcp:inspect-legacy", () => mcpOperations.inspectLegacy());
  guarded("mcp:adopt-legacy", (keys?: unknown) => {
    if (keys !== undefined && !isStringArray(keys)) {
      throw new Error("旧版 MCP 接管参数无效");
    }
    return mcpOperations.adoptLegacy(keys);
  });
  guarded("mcp:preview", (action: unknown, serverId: unknown, toolId: unknown, envValues?: unknown, force?: unknown, credentialMode?: unknown) => {
    if (typeof action !== "string" || !["install", "update", "uninstall"].includes(action) ||
      typeof serverId !== "string" || !serverId ||
      (toolId !== "antigravity" && toolId !== "codex") ||
      (force !== undefined && typeof force !== "boolean") ||
      (credentialMode !== undefined && credentialMode !== "inline_local" && credentialMode !== "env_ref")) {
      throw new Error("MCP 预览参数无效");
    }
    const parsedEnv: Record<string, string> = {};
    if (envValues !== undefined) {
      if (typeof envValues !== "object" || envValues === null || Array.isArray(envValues)) {
        throw new Error("MCP 环境变量参数无效");
      }
      for (const [k, v] of Object.entries(envValues as Record<string, unknown>)) {
        if (typeof v !== "string") throw new Error("MCP 环境变量值必须是字符串");
        parsedEnv[k] = v;
      }
    }
    return mcpOperations.preview(
      action as "install" | "update" | "uninstall",
      serverId,
      toolId as McpToolId,
      parsedEnv,
      { force: force === true, credentialMode },
    );
  });
  guarded("mcp:apply", (token: unknown) => {
    if (typeof token !== "string" || !token) throw new Error("MCP 应用令牌无效");
    return mcpOperations.apply(token);
  });
  guarded("mcp:forget", (toolId: unknown, id: unknown) => {
    if ((toolId !== "antigravity" && toolId !== "codex") || typeof id !== "string" || !id) {
      throw new Error("清除 MCP 记录参数无效");
    }
    return mcpOperations.forgetReceipt(toolId, id);
  });
  guarded("mcp:clear-preview", () => mcpOperations.clearPreview());
  guarded("evolution:list", () => evolutionOperations.list());
  guarded("improvements:list", () => improvementOperations.list());
  guarded("improvements:reviewer", () => improvementOperations.inspectReviewer());
  guarded("improvements:import", async () => {
    const result = await dialog.showOpenDialog(requireWindow(), { title: "导入改进包", buttonLabel: "导入", filters: [{ name: "改进包 JSON", extensions: ["json"] }], properties: ["openFile", "noResolveAliases"] });
    if (result.canceled || !result.filePaths[0]) return undefined;
    return improvementOperations.importFile(result.filePaths[0]);
  });
  guarded("improvements:start", async (id: unknown, options?: unknown) => {
    if (typeof id !== "string") throw new Error("改进包标识无效");
    if (options !== undefined && (typeof options !== "object" || options === null || Array.isArray(options))) throw new Error("审核参数无效");
    const value = options as { notes?: unknown; rebuild?: unknown } | undefined;
    if (value?.notes !== undefined && typeof value.notes !== "string") throw new Error("补充要求无效");
    if (value?.rebuild !== undefined && typeof value.rebuild !== "boolean") throw new Error("重新整理参数无效");
    return improvementOperations.start(id, { notes: value?.notes, rebuild: value?.rebuild });
  });
  guarded("improvements:cancel", async (id: unknown) => {
    if (typeof id !== "string") throw new Error("改进包标识无效");
    return improvementOperations.cancel(id);
  });
  guarded("improvements:refresh", async (id: unknown) => {
    if (typeof id !== "string") throw new Error("改进包标识无效");
    return improvementOperations.refresh(id);
  });
  guarded("evolution:open-contribution", async (url: unknown) => {
    if (typeof url !== "string" || !/^https:\/\/github\.com\/yadan177\/ZhiShu\/pull\/[1-9]\d*$/.test(url)) throw new Error("PR 链接无效");
    await shell.openExternal(url);
  });
  guarded("rules:preview-install", async (stackOrRequest: unknown, platforms?: unknown) => {
    if (typeof stackOrRequest === "string") {
      if (!Object.hasOwn(STACK_PACKS, stackOrRequest)) throw new Error("技术栈选项无效");
      if (!isStringArray(platforms)) throw new Error("请选择至少一个受支持的平台");
      return operations.previewInstall(requireProject(), stackOrRequest as StackChoice, platforms as PlatformChoice[]);
    }
    if (typeof stackOrRequest !== "object" || stackOrRequest === null || Array.isArray(stackOrRequest)) {
      throw new Error("安装配置参数无效");
    }
    const raw = stackOrRequest as Record<string, unknown>;
    if (!isStringArray(raw.rulepacks) || raw.rulepacks.length === 0) throw new Error("请选择至少一个规则包");
    if (!isStringArray(raw.targets) || raw.targets.length === 0) throw new Error("请选择至少一个受支持的平台");
    const request: InstallRequest = {
      rulepacks: raw.rulepacks,
      targets: raw.targets as PlatformChoice[],
      source: parseRuleSource(raw.source),
    };
    return operations.previewInstall(requireProject(), request);
  });
  guarded("rules:apply-install", () => operations.applyInstall(requireProject()));
  guarded("rules:check-update", (targets?: unknown, rulepacks?: unknown) => {
    if (targets !== undefined && !isStringArray(targets)) {
      throw new Error("请选择至少一个受支持的平台");
    }
    if (rulepacks !== undefined && !isStringArray(rulepacks)) {
      throw new Error("规则包列表无效");
    }
    return operations.checkUpdate(
      requireProject(),
      targets as PlatformChoice[] | undefined,
      rulepacks,
    );
  });
  guarded("rules:preview-update", () => operations.previewUpdate(requireProject()));
  guarded("rules:apply-update", () => operations.applyUpdate(requireProject()));
  guarded("rules:preview-uninstall", () => operations.previewUninstall(requireProject()));
  guarded("rules:apply-uninstall", () => operations.applyUninstall(requireProject()));
  guarded("rules:preview-repair", async (rawRequest?: unknown) => {
    if (rawRequest === undefined) return operations.previewRepair(requireProject());
    if (typeof rawRequest !== "object" || rawRequest === null || Array.isArray(rawRequest)) {
      throw new Error("修复配置参数无效");
    }
    const raw = rawRequest as Record<string, unknown>;
    if (!isStringArray(raw.rulepacks) || raw.rulepacks.length === 0) throw new Error("请选择至少一个规则包");
    if (!isStringArray(raw.targets) || raw.targets.length === 0) throw new Error("请选择至少一个受支持的平台");
    const request: InstallRequest = {
      rulepacks: raw.rulepacks,
      targets: raw.targets as PlatformChoice[],
      source: parseRuleSource(raw.source),
    };
    return operations.previewRepair(requireProject(), request);
  });
  guarded("rules:apply-repair", () => operations.applyRepair(requireProject()));
  guarded("rules:preview-force-uninstall", () => operations.previewForceUninstall(requireProject()));
  guarded("rules:apply-force-uninstall", () => operations.applyForceUninstall(requireProject()));
  guarded("rules:clear-preview", () => operations.clearPreview());
  guarded("software-update:state", async () => softwareUpdate.getState());
  guarded("software-update:check", () => softwareUpdate.check());
  guarded("software-update:download", () => softwareUpdate.download());
  guarded("software-update:cancel", async () => softwareUpdate.cancelDownload());
  guarded("software-update:install", async () => {
    if (activeFileTasks > 0 || improvementOperations?.running) throw new Error("文件操作仍在进行，请完成后再安装软件更新");
    installingUpdate = true;
    try {
      const outcome = await softwareUpdate.install();
      if (outcome.phase !== "installing") {
        installingUpdate = false;
      }
      return outcome;
    } catch (error) {
      installingUpdate = false;
      throw error;
    }
  });
  guarded("software-update:open-download", () => softwareUpdate.openDownloadPage());
}

function loadAppIcon(): Electron.NativeImage | undefined {
  const filename = process.platform === "darwin" ? "icon-mac.png" : "icon.png";
  const icon = nativeImage.createFromPath(path.join(__dirname, "../assets", filename));
  return icon.isEmpty() ? undefined : icon;
}

/** 共享应用来源、默认会话和 preload，发送方守卫只给副窗开放文档 IPC。 */
async function openDocsWindow(slug?: string): Promise<void> {
  if (docsWindow && !docsWindow.isDestroyed()) {
    if (slug) await docsWindow.loadFile(path.join(__dirname, "../dist/index.html"), { query: { view: "docs", slug } });
    if (docsWindow.isMinimized()) docsWindow.restore();
    docsWindow.show();
    docsWindow.focus();
    return;
  }
  docsWindow = new BrowserWindow({
    width: 1000, height: 780, minWidth: 760, minHeight: 560, show: false, title: "智枢 · 产品文档",
    webPreferences: { preload: path.join(__dirname, "preload.cjs"), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  const opened = docsWindow;
  opened.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  opened.webContents.on("will-navigate", (event) => event.preventDefault());
  opened.once("ready-to-show", () => opened.show());
  opened.on("closed", () => { if (docsWindow === opened) docsWindow = undefined; });
  await opened.loadFile(path.join(__dirname, "../dist/index.html"), { query: { view: "docs", ...(slug ? { slug } : {}) } });
}

function createWindow(): void {
  const appIcon = loadAppIcon();
  window = new BrowserWindow({
    width: 1200,
    height: 820,
    minWidth: 920,
    minHeight: 680,
    show: false,
    title: developmentProfile ? "智枢（开发验证）" : "智枢",
    ...(appIcon ? { icon: appIcon } : {}),
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  if (developmentProfile) window.on("page-title-updated", (event) => event.preventDefault());
  window.webContents.on("will-navigate", (event) => event.preventDefault());
  window.once("ready-to-show", () => {
    window?.show();
    if (!didInitialUpdateCheck) {
      didInitialUpdateCheck = true;
      void softwareUpdate.check();
    }
  });
  window.on("focus", () => {
    if (window && !window.isDestroyed()) {
      window.webContents.send("evolution:updated");
    }
  });
  void window.loadFile(path.join(__dirname, "../dist/index.html"));
  window.on("closed", () => {
    window = undefined;
    selectedProject = undefined;
    pluginInspection = undefined;
    void operations.clearPreview().catch(() => {});
    void assetOperations?.clearPreview().catch(() => {});
    void mcpOperations?.clearPreview().catch(() => {});
  });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!window || window.isDestroyed()) {
      if (app.isReady()) createWindow();
      return;
    }
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
  });

  app.on("before-quit", () => {
    stopEvolutionWatchers();
    softwareUpdate.cancelDownload();
    improvementOperations?.stop();
    if (improvementQueueTimer) clearInterval(improvementQueueTimer);
    void operations.clearPreview().catch(() => {});
  });

  app.whenReady().then(async () => {
    app.setName("智枢");
    if (process.platform === "darwin") {
      Menu.setApplicationMenu(
        Menu.buildFromTemplate([
          {
            label: "智枢",
            submenu: [
              { role: "about", label: "关于智枢" },
              { type: "separator" },
              { role: "services", label: "服务" },
              { type: "separator" },
              { role: "hide", label: "隐藏智枢" },
              { role: "hideOthers", label: "隐藏其他" },
              { role: "unhide", label: "全部显示" },
              { type: "separator" },
              { role: "quit", label: "退出智枢" },
            ],
          },
          {
            label: "编辑",
            submenu: [
              { role: "undo", label: "撤销" },
              { role: "redo", label: "重做" },
              { type: "separator" },
              { role: "cut", label: "剪切" },
              { role: "copy", label: "拷贝" },
              { role: "paste", label: "粘贴" },
              { role: "selectAll", label: "全选" },
            ],
          },
          {
            label: "窗口",
            submenu: [
              { role: "minimize", label: "最小化" },
              { role: "zoom", label: "缩放" },
              { role: "close", label: "关闭窗口" },
            ],
          },
        ]),
      );
    }
    const appIcon = loadAppIcon();
    if (process.platform === "darwin" && app.dock && appIcon) {
      app.dock.setIcon(appIcon);
    }
    registry = new ProjectRegistry(path.join(app.getPath("userData"), "projects.json"));
    const builtinPluginsDir = app.isPackaged
      ? path.join(process.resourcesPath, "plugins")
      : path.resolve(__dirname, "../../../plugins");
    pluginLibrary = new PluginLibrary(path.join(app.getPath("userData"), "plugin-imports"), [builtinPluginsDir]);
    pluginUpdates = new PluginUpdates(path.join(app.getPath("userData"), "official-plugins"), pluginLibrary, electronFetch);
    await pluginUpdates.initialize();
    const profilePaths = developmentProfile ? {
      userHome: path.join(developmentProfile, "user-home"),
      codexHome: path.join(developmentProfile, "user-home/.codex"),
    } : {};
    assetOperations = new AssetOperations(
      pluginLibrary,
      path.join(app.getPath("userData"), "ide-assets"),
      developmentProfile
        ? { ...profilePaths, legacyReceiptDirs: [path.join(developmentProfile, "legacy-receipts")] }
        : profilePaths,
    );
    mcpOperations = new McpOperations(
      path.join(app.getPath("userData"), "mcp-assets"),
      developmentProfile
        ? { ...profilePaths, legacyReceiptDirs: [path.join(developmentProfile, "legacy-mcp-receipts")] }
        : { ...profilePaths, fetch: electronFetch },
    );
    docsService = new DocsService({
      sourceDir: app.isPackaged ? path.join(process.resourcesPath, "docs") : path.resolve(__dirname, "../../../项目文档/产品文档/官方产品文档"),
      ...(developmentProfile ? { devProfile: developmentProfile } : {}),
    });
    await docsService.syncAiDocsToHome();
    toolInspector = new ToolInspector(profilePaths);
    ruleLibrary = new RuleLibrary(path.join(app.getPath("userData"), "rule-library"));
    const evolutionStateDir =
      !developmentProfile && process.env.ZHISHU_EVOLUTION_DIR && path.isAbsolute(process.env.ZHISHU_EVOLUTION_DIR)
        ? process.env.ZHISHU_EVOLUTION_DIR
        : path.join(app.getPath("userData"), "evolution");
    evolutionOperations = new EvolutionOperations(evolutionStateDir, {
      registry,
      sourceManager: { list: async () => [] },
      ruleLibrary,
    });
    improvementOperations = new ImprovementOperations(evolutionStateDir, new ImprovementLibrary(path.join(app.getPath("userData"), "improvement-workspaces"), ruleLibrary), undefined, undefined, emitEvolutionUpdated, () => !installingUpdate, (item) => checkImprovementPublication(item, electronFetch));
    await improvementOperations.initialize();
    improvementQueueTimer = setInterval(() => { if (!installingUpdate) void improvementOperations.drain().catch(() => {}); }, 5000);
    void improvementOperations.drain().catch(() => {});
    startEvolutionWatchers(evolutionStateDir);
    registerHandlers();
    createWindow();
    app.on("activate", () => { if (!window || window.isDestroyed()) createWindow(); });
  });

  app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
}
