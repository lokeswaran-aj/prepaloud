"use client";

import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";

interface ResourceEntry<T> {
  data: T | undefined;
  hasData: boolean;
  version: number;
  updatedAt: number;
  inFlight: Promise<T | null> | null;
  listeners: Set<() => void>;
}

const store = new Map<string, ResourceEntry<unknown>>();
const REVALIDATE_DEDUPE_MS = 1_000;

function getEntry<T>(key: string): ResourceEntry<T> {
  let entry = store.get(key) as ResourceEntry<T> | undefined;
  if (!entry) {
    entry = {
      data: undefined,
      hasData: false,
      version: 0,
      updatedAt: 0,
      inFlight: null,
      listeners: new Set(),
    };
    store.set(key, entry as ResourceEntry<unknown>);
  }
  return entry;
}

function emit<T>(entry: ResourceEntry<T>) {
  for (const listener of entry.listeners) {
    listener();
  }
}

export function setLiveResourceData<T>(
  key: string,
  updater: T | ((prev: T) => T),
  fallback?: T,
) {
  const entry = getEntry<T>(key);
  const current = entry.hasData ? (entry.data as T) : fallback;
  const next =
    typeof updater === "function"
      ? (updater as (prev: T) => T)(current as T)
      : updater;

  entry.data = next;
  entry.hasData = true;
  entry.version += 1;
  entry.updatedAt = Date.now();
  emit(entry);
}

export async function revalidateLiveResource<T>(
  key: string,
  extract: (payload: unknown) => T | null,
  options?: { force?: boolean },
): Promise<T | null> {
  const entry = getEntry<T>(key);
  const now = Date.now();

  if (entry.inFlight) {
    return entry.inFlight;
  }

  if (
    !options?.force &&
    entry.updatedAt > 0 &&
    now - entry.updatedAt < REVALIDATE_DEDUPE_MS
  ) {
    return entry.hasData ? (entry.data as T) : null;
  }

  const requestVersion = entry.version;

  const request = (async () => {
    try {
      const response = await fetch(key, { cache: "no-store" });
      if (!response.ok) return null;
      const json: unknown = await response.json();
      const extracted = extract(json);
      if (extracted === null) return null;

      // Discard stale GET responses if a newer client mutation landed while in flight
      if (entry.version !== requestVersion) {
        return entry.hasData ? (entry.data as T) : null;
      }

      entry.data = extracted;
      entry.hasData = true;
      entry.version += 1;
      entry.updatedAt = Date.now();
      emit(entry);
      return extracted;
    } catch {
      // Transient network errors are ignored; next poll/focus/navigation retries
      return null;
    } finally {
      entry.inFlight = null;
    }
  })();

  entry.inFlight = request;
  return request;
}

export function clearAllLiveResources() {
  for (const entry of store.values()) {
    entry.data = undefined;
    entry.hasData = false;
    entry.version += 1;
    entry.updatedAt = 0;
    entry.inFlight = null;
    emit(entry);
  }
  store.clear();
}

export interface UseLiveResourceOptions<T> {
  key: string;
  initialData: T;
  extract: (payload: unknown) => T | null;
  shouldPoll?: (data: T) => boolean;
  pollIntervalMs?: number;
}

/**
 * Shared client resource store compatible with Next.js 16 `cacheComponents`
 * and React `<Activity>` route preservation.
 *
 * - Keeps every visible and hidden route subscribed to the same live snapshot
 *   for a given API endpoint so mutations on one page appear instantly on all
 *   other pages with zero stale flash.
 * - Revalidates whenever a route becomes visible again (including `<Activity>`
 *   hidden -> visible transitions) and on browser tab focus.
 * - Guards against out-of-order GET responses overwriting newer mutations via
 *   a monotonic version counter and deduplicates concurrent fetches/polling.
 */
export function useLiveResource<T>({
  key,
  initialData,
  extract,
  shouldPoll,
  pollIntervalMs = 3_000,
}: UseLiveResourceOptions<T>) {
  const extractRef = useRef(extract);
  const shouldPollRef = useRef(shouldPoll);

  useEffect(() => {
    extractRef.current = extract;
  }, [extract]);

  useEffect(() => {
    shouldPollRef.current = shouldPoll;
  }, [shouldPoll]);

  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      const entry = getEntry<T>(key);
      entry.listeners.add(onStoreChange);
      return () => {
        entry.listeners.delete(onStoreChange);
      };
    },
    [key],
  );

  const getSnapshot = useCallback(() => {
    const entry = getEntry<T>(key);
    return entry.hasData ? (entry.data as T) : initialData;
  }, [key, initialData]);

  const getServerSnapshot = useCallback(() => initialData, [initialData]);

  const data = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  // Seed store once on first mount without overwriting fresher shared data,
  // and revalidate immediately on every mount / `<Activity>` hidden -> visible
  // transition plus window focus.
  useEffect(() => {
    const entry = getEntry<T>(key);
    if (!entry.hasData) {
      entry.data = initialData;
      entry.hasData = true;
    }

    const doRevalidate = () => {
      const current = entry.hasData ? (entry.data as T) : initialData;
      const isProcessing = shouldPollRef.current
        ? shouldPollRef.current(current)
        : false;
      void revalidateLiveResource(
        key,
        (payload) => extractRef.current(payload),
        { force: isProcessing },
      );
    };

    doRevalidate();

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        doRevalidate();
      }
    };
    const handleFocus = () => {
      doRevalidate();
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("focus", handleFocus);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("focus", handleFocus);
    };
    // Intentionally depend only on `key` so `<Activity>` re-runs on show/hide
    // without looping on every `initialData` reference change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const polling = shouldPoll ? shouldPoll(data) : false;

  useEffect(() => {
    if (!polling) return;
    const interval = window.setInterval(() => {
      void revalidateLiveResource(
        key,
        (payload) => extractRef.current(payload),
        { force: true },
      );
    }, pollIntervalMs);

    return () => window.clearInterval(interval);
  }, [key, polling, pollIntervalMs]);

  const setData = useCallback(
    (updater: T | ((prev: T) => T)) => {
      setLiveResourceData(key, updater, initialData);
    },
    [key, initialData],
  );

  const refresh = useCallback(async () => {
    return revalidateLiveResource(
      key,
      (payload) => extractRef.current(payload),
      { force: true },
    );
  }, [key]);

  return { data, setData, refresh };
}
