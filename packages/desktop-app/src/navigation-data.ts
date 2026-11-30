import {
  formatErrorMessage,
  type AssetsApi,
  type McpServerDefinition,
  type PluginSource,
  type ToolsSnapshot,
} from "./types";

const CACHE_TTL_MS = 10_000;

interface NavigationValues {
  sources: PluginSource[];
  mcpCatalog: McpServerDefinition[];
  snapshot: ToolsSnapshot;
}

type DataKey = keyof NavigationValues;
type ErrorKey = DataKey | "updates";

export interface NavigationState extends Partial<NavigationValues> {
  pending: Partial<Record<DataKey, boolean>>;
  errors: Partial<Record<ErrorKey, string>>;
}

interface ReadResult<T> {
  value: T;
  error?: string;
}

interface CacheEntry {
  expiresAt: number;
  generation: number;
  pending?: Promise<void>;
}

/** Shared read models survive page unmounts; previews and credential forms stay page-local. */
export class NavigationDataStore {
  private state: NavigationState = { pending: {}, errors: {} };
  private readonly listeners = new Set<() => void>();
  private readonly entries: Record<DataKey, CacheEntry> = {
    sources: { expiresAt: 0, generation: 0 },
    mcpCatalog: { expiresAt: 0, generation: 0 },
    snapshot: { expiresAt: 0, generation: 0 },
  };
  private updatePending?: Promise<void>;
  private lastPluginStatus?: string;

  constructor(private readonly api: AssetsApi, private readonly now = Date.now) {}

  getSnapshot = (): NavigationState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  private publish(next: NavigationState): void {
    this.state = next;
    for (const listener of this.listeners) listener();
  }

  private read<K extends DataKey>(
    key: K,
    loader: () => Promise<ReadResult<NavigationValues[K]>>,
    fresh: boolean,
  ): Promise<void> {
    const entry = this.entries[key];
    if (!fresh && entry.pending) return entry.pending;
    if (!fresh && this.state[key] !== undefined && this.now() < entry.expiresAt) return Promise.resolve();
    // A post-mutation refresh supersedes older reads, even if they finish later.
    const generation = ++entry.generation;
    entry.expiresAt = 0;
    this.publish({ ...this.state, pending: { ...this.state.pending, [key]: true }, errors: { ...this.state.errors, [key]: undefined } });
    const pending = Promise.resolve().then(loader).then(({ value, error }) => {
      if (entry.generation !== generation) return;
      entry.expiresAt = error ? 0 : this.now() + CACHE_TTL_MS;
      this.publish({ ...this.state, [key]: value, errors: { ...this.state.errors, [key]: error } });
    }).catch((problem: unknown) => {
      if (entry.generation !== generation) return;
      // Keep the last successful data visible; failed reads are retried on the next entry.
      this.publish({ ...this.state, errors: { ...this.state.errors, [key]: formatErrorMessage(problem) } });
    }).finally(() => {
      if (entry.generation !== generation) return;
      entry.pending = undefined;
      this.publish({ ...this.state, pending: { ...this.state.pending, [key]: false } });
    });
    entry.pending = pending;
    return pending;
  }

  private readSources(fresh: boolean): Promise<void> {
    return this.read("sources", async () => ({ value: await this.api.listPluginImports() }), fresh);
  }

  private async loadToolsSnapshot(): Promise<ReadResult<ToolsSnapshot>> {
    if (this.api.getToolsSnapshot) return { value: await this.api.getToolsSnapshot() };
    // Older preloads expose separate queries. Preserve successful sections on partial failure.
    const keys = ["tools", "assets", "mcps", "legacyAssets", "legacyMcps"] as const;
    const results = await Promise.allSettled([
      this.api.inspectTools(),
      this.api.listUserAssets(),
      this.api.listInstalledMcps(),
      this.api.inspectLegacyAssets?.() ?? Promise.resolve([]),
      this.api.inspectLegacyMcps?.() ?? Promise.resolve([]),
    ] as const);
    const previous = this.state.snapshot;
    const errors = results.flatMap((result, index) => result.status === "rejected" ? [`${keys[index]}: ${formatErrorMessage(result.reason)}`] : []);
    return {
      value: {
        tools: results[0].status === "fulfilled" ? results[0].value : previous?.tools ?? [],
        assets: results[1].status === "fulfilled" ? results[1].value : previous?.assets ?? [],
        mcps: results[2].status === "fulfilled" ? results[2].value : previous?.mcps ?? [],
        legacyAssets: results[3].status === "fulfilled" ? results[3].value : previous?.legacyAssets ?? [],
        legacyMcps: results[4].status === "fulfilled" ? results[4].value : previous?.legacyMcps ?? [],
      },
      error: errors.length ? errors.join("；") : undefined,
    };
  }

  /** Local sections publish independently; no network request is on their critical path. */
  async refresh(fresh = false): Promise<void> {
    await Promise.all([
      this.readSources(fresh),
      this.read("mcpCatalog", async () => ({ value: await this.api.listMcpCatalog() }), fresh),
      this.read("snapshot", () => this.loadToolsSnapshot(), fresh),
    ]);
  }

  checkUpdates(force = false): Promise<void> {
    if (!this.api.checkPluginUpdates) return Promise.resolve();
    if (this.updatePending) return this.updatePending;
    this.updatePending = Promise.resolve().then(async () => {
      const status = await this.api.checkPluginUpdates!(force);
      this.publish({ ...this.state, errors: { ...this.state.errors, updates: status.error } });
      if (status.error) return;
      const token = `${status.version ?? ""}:${status.checkedAt ?? ""}`;
      if (force || token !== this.lastPluginStatus) {
        this.lastPluginStatus = token;
        // The updater may have registered new candidates; installed assets are unchanged.
        await this.readSources(true);
      }
    }).catch((problem: unknown) => {
      this.publish({ ...this.state, errors: { ...this.state.errors, updates: formatErrorMessage(problem) } });
    }).finally(() => { this.updatePending = undefined; });
    return this.updatePending;
  }
}

const stores = new WeakMap<AssetsApi, NavigationDataStore>();

export function getNavigationData(api: AssetsApi): NavigationDataStore {
  let store = stores.get(api);
  if (!store) {
    store = new NavigationDataStore(api);
    stores.set(api, store);
  }
  return store;
}
