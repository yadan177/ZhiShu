import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("zhishu", {
  listUserAssets: () => ipcRenderer.invoke("assets:list"),
  inspectLegacyAssets: () => ipcRenderer.invoke("assets:inspect-legacy"),
  adoptLegacyAssets: (keys?: string[]) => ipcRenderer.invoke("assets:adopt-legacy", keys),
  previewUserAsset: (action: string, key: string, ide: string, id?: string, force?: boolean) =>
    ipcRenderer.invoke("assets:preview", action, key, ide, id, force),
  applyUserAsset: (token: string) => ipcRenderer.invoke("assets:apply", token),
  forgetUserAsset: (ide: string, id: string) => ipcRenderer.invoke("assets:forget", ide, id),
  clearUserAssetPreview: () => ipcRenderer.invoke("assets:clear-preview"),
  inspectTools: () => ipcRenderer.invoke("tools:inspect"),
  getToolsSnapshot: () => ipcRenderer.invoke("tools:snapshot"),
  listMcpCatalog: () => ipcRenderer.invoke("mcp:catalog"),
  saveCustomMcp: (definition: unknown, updateExisting?: boolean) =>
    ipcRenderer.invoke("mcp:save-custom", definition, updateExisting),
  removeCustomMcp: (id: string) => ipcRenderer.invoke("mcp:remove-custom", id),
  listInstalledMcps: () => ipcRenderer.invoke("mcp:list"),
  inspectLegacyMcps: () => ipcRenderer.invoke("mcp:inspect-legacy"),
  adoptLegacyMcps: (keys?: string[]) => ipcRenderer.invoke("mcp:adopt-legacy", keys),
  previewMcp: (action: string, serverId: string, toolId: string, envValues?: Record<string, string>, force?: boolean) =>
    ipcRenderer.invoke("mcp:preview", action, serverId, toolId, envValues, force),
  applyMcp: (token: string) => ipcRenderer.invoke("mcp:apply", token),
  forgetMcp: (toolId: string, id: string) => ipcRenderer.invoke("mcp:forget", toolId, id),
  clearMcpPreview: () => ipcRenderer.invoke("mcp:clear-preview"),
  listEvolutionProposals: () => ipcRenderer.invoke("evolution:list"),
  listImprovements: () => ipcRenderer.invoke("improvements:list"),
  inspectEvolutionReviewer: () => ipcRenderer.invoke("improvements:reviewer"),
  importImprovement: () => ipcRenderer.invoke("improvements:import"),
  startImprovement: (id: string, options?: { notes?: string; rebuild?: boolean }) => ipcRenderer.invoke("improvements:start", id, options),
  cancelImprovement: (id: string) => ipcRenderer.invoke("improvements:cancel", id),
  refreshImprovement: (id: string) => ipcRenderer.invoke("improvements:refresh", id),
  openContribution: (url: string) => ipcRenderer.invoke("evolution:open-contribution", url),
  onEvolutionUpdated: (listener: () => void) => {
    const handler = () => listener();
    ipcRenderer.on("evolution:updated", handler);
    return () => ipcRenderer.removeListener("evolution:updated", handler);
  },
  listPluginImports: () => ipcRenderer.invoke("plugins:list"),
  checkPluginUpdates: (force?: boolean) => ipcRenderer.invoke("plugins:check-updates", force),
  readPluginSkill: (key: string, skillSlug: string) => ipcRenderer.invoke("plugins:read-skill", key, skillSlug),
  inspectPluginSource: () => ipcRenderer.invoke("plugins:inspect"),
  importPluginSource: () => ipcRenderer.invoke("plugins:import"),
  exportTraeWorkSkill: (key: string) => ipcRenderer.invoke("plugins:export-traework", key),
  chooseProject: () => ipcRenderer.invoke("project:choose"),
  listProjects: () => ipcRenderer.invoke("project:list"),
  selectProject: (root: string) => ipcRenderer.invoke("project:select", root),
  forgetProject: (root: string) => ipcRenderer.invoke("project:forget", root),
  inspectProject: () => ipcRenderer.invoke("project:inspect"),
  recoverProject: (root?: string) => ipcRenderer.invoke("project:recover", root),
  previewInstall: (stackOrRequest: unknown, platforms?: string[]) => ipcRenderer.invoke("rules:preview-install", stackOrRequest, platforms),
  applyInstall: () => ipcRenderer.invoke("rules:apply-install"),
  checkUpdate: (platforms?: string[], rulepacks?: string[]) => ipcRenderer.invoke("rules:check-update", platforms, rulepacks),
  previewUpdate: () => ipcRenderer.invoke("rules:preview-update"),
  applyUpdate: () => ipcRenderer.invoke("rules:apply-update"),
  previewUninstall: () => ipcRenderer.invoke("rules:preview-uninstall"),
  applyUninstall: () => ipcRenderer.invoke("rules:apply-uninstall"),
  previewRepair: (request?: unknown) => ipcRenderer.invoke("rules:preview-repair", request),
  applyRepair: () => ipcRenderer.invoke("rules:apply-repair"),
  previewForceUninstall: () => ipcRenderer.invoke("rules:preview-force-uninstall"),
  applyForceUninstall: () => ipcRenderer.invoke("rules:apply-force-uninstall"),
  clearPreview: () => ipcRenderer.invoke("rules:clear-preview"),
  getSoftwareUpdate: () => ipcRenderer.invoke("software-update:state"),
  checkSoftwareUpdate: () => ipcRenderer.invoke("software-update:check"),
  downloadSoftwareUpdate: () => ipcRenderer.invoke("software-update:download"),
  cancelSoftwareDownload: () => ipcRenderer.invoke("software-update:cancel"),
  installSoftwareUpdate: () => ipcRenderer.invoke("software-update:install"),
  openSoftwareDownload: () => ipcRenderer.invoke("software-update:open-download"),
  onSoftwareUpdate: (listener: (state: unknown) => void) => {
    const handler = (_event: Electron.IpcRendererEvent, state: unknown) => listener(state);
    ipcRenderer.on("software-update:state", handler);
    return () => ipcRenderer.removeListener("software-update:state", handler);
  },
});
