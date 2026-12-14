const GLOBAL_KEY = Symbol.for("prepaloud.activeBackgroundTasks");

type TaskRegistry = Map<string, AbortController>;

function getRegistry(): TaskRegistry {
  const g = globalThis as Record<symbol, TaskRegistry | undefined>;
  if (!g[GLOBAL_KEY]) {
    g[GLOBAL_KEY] = new Map<string, AbortController>();
  }
  return g[GLOBAL_KEY];
}

export function resumeTaskKey(resumeId: string): string {
  return `resume:${resumeId}`;
}

export function jobTaskKey(jobId: string): string {
  return `job:${jobId}`;
}

export function sessionGradeTaskKey(sessionId: string): string {
  return `session-grade:${sessionId}`;
}

/**
 * Register an AbortController for a background parse/scrape task.
 * If an older in-process run exists for the same key (e.g. a reparse),
 * the previous run is aborted first.
 */
export function beginBackgroundTask(key: string): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  const registry = getRegistry();
  const existing = registry.get(key);
  if (existing && !existing.signal.aborted) {
    existing.abort(new Error("superseded"));
  }

  const controller = new AbortController();
  registry.set(key, controller);

  return {
    signal: controller.signal,
    cleanup: () => {
      if (registry.get(key) === controller) {
        registry.delete(key);
      }
    },
  };
}

/**
 * Abort an in-process background task (best-effort same-instance cancellation;
 * cross-instance cancellation is enforced via DB row existence checks).
 */
export function cancelBackgroundTask(key: string, reason = "deleted"): boolean {
  const registry = getRegistry();
  const controller = registry.get(key);
  if (!controller) return false;

  registry.delete(key);
  if (!controller.signal.aborted) {
    controller.abort(new Error(reason));
  }
  return true;
}

export function isTaskAborted(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  if (error instanceof Error && error.name === "AbortError") return true;
  return false;
}

/**
 * Sleep for `ms`, resolving `false` immediately if `signal` aborts.
 */
export function sleepWithAbort(
  ms: number,
  signal?: AbortSignal,
): Promise<boolean> {
  if (signal?.aborted) return Promise.resolve(false);

  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve(true);
    }, ms);

    function onAbort() {
      clearTimeout(timer);
      resolve(false);
    }

    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
