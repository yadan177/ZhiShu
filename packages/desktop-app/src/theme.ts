export type ThemeMode = "system" | "light" | "dark";
export type ResolvedTheme = Exclude<ThemeMode, "system">;
export const THEME_STORAGE_KEY = "zhishu.themeMode";
export const THEME_OPTIONS = [
  { value: "system", label: "跟随系统" },
  { value: "light", label: "浅色" },
  { value: "dark", label: "深色" },
] as const;

export function parseThemeMode(value: unknown): ThemeMode {
  return value === "light" || value === "dark" ? value : "system";
}

export function resolveTheme(mode: ThemeMode, prefersDark: boolean): ResolvedTheme {
  return mode === "system" ? (prefersDark ? "dark" : "light") : mode;
}

interface ThemeEnvironment {
  storage?: Pick<Storage, "getItem" | "setItem">;
  media: Pick<MediaQueryList, "matches" | "addEventListener" | "removeEventListener">;
  root: Pick<HTMLElement, "setAttribute"> & { style: Pick<CSSStyleDeclaration, "colorScheme"> };
  listenStorage: (listener: (event: Pick<StorageEvent, "key" | "storageArea">) => void) => () => void;
}

/** 每个窗口各持一份控制器；storage 事件只读取最新偏好，不回写，避免跨窗回声。 */
export function createThemeController(environment: ThemeEnvironment) {
  const listeners = new Set<() => void>();
  function readPreference(): ThemeMode {
    try { return parseThemeMode(environment.storage?.getItem(THEME_STORAGE_KEY)); }
    catch { return "system"; }
  }
  let mode = readPreference();
  function apply() {
    const resolved = resolveTheme(mode, environment.media.matches);
    environment.root.setAttribute("data-theme", resolved);
    environment.root.style.colorScheme = resolved;
  }
  function publish() { apply(); listeners.forEach((listener) => listener()); }
  const onSystemChange = () => { if (mode === "system") publish(); };
  const stopStorage = environment.listenStorage((event) => {
    if (event.key !== null && event.key !== THEME_STORAGE_KEY) return;
    if (event.storageArea && event.storageArea !== environment.storage) return;
    mode = readPreference();
    publish();
  });
  environment.media.addEventListener("change", onSystemChange);
  apply();
  return {
    getMode: () => mode,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    setMode(next: ThemeMode) {
      mode = parseThemeMode(next);
      // 存储被宿主禁用时，本窗口仍可切换；不阻断桌面业务。
      try { environment.storage?.setItem(THEME_STORAGE_KEY, mode); } catch { /* 内存偏好仍生效。 */ }
      publish();
    },
    dispose() { stopStorage(); environment.media.removeEventListener("change", onSystemChange); listeners.clear(); },
  };
}

let controller: ReturnType<typeof createThemeController> | undefined;
export function initializeTheme() {
  if (controller) return controller;
  let storage: Storage | undefined;
  try { storage = window.localStorage; } catch { /* 只读或受限存储环境。 */ }
  controller = createThemeController({
    storage,
    media: window.matchMedia("(prefers-color-scheme: dark)"),
    root: document.documentElement,
    listenStorage(listener) {
      window.addEventListener("storage", listener);
      return () => window.removeEventListener("storage", listener);
    },
  });
  return controller;
}
export const getThemeMode = () => initializeTheme().getMode();
export const subscribeTheme = (listener: () => void) => initializeTheme().subscribe(listener);
export const setThemeMode = (mode: ThemeMode) => initializeTheme().setMode(mode);
