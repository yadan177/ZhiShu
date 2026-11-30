import { useEffect, useMemo, useSyncExternalStore } from "react";
import { getNavigationData, type NavigationState } from "./navigation-data";
import type { AssetsApi } from "./types";

const EMPTY: NavigationState = { pending: {}, errors: {} };
const emptySnapshot = () => EMPTY;
const emptySubscribe = () => () => {};

export function useNavigationData(api?: AssetsApi): NavigationState {
  const store = useMemo(() => api ? getNavigationData(api) : undefined, [api]);
  const state = useSyncExternalStore(store?.subscribe ?? emptySubscribe, store?.getSnapshot ?? emptySnapshot);
  useEffect(() => {
    if (!store) return;
    void store.refresh();
    void store.checkUpdates();
    // Unmount removes the subscription. Shared reads can finish for the next page.
  }, [store]);
  return state;
}
