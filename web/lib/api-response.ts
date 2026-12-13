import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";

/**
 * Return JSON for authenticated/dynamic API endpoints with strict non-caching
 * headers so neither browser HTTP caches nor proxies serve stale private data.
 */
export function noStoreJson<T>(body: T, init?: ResponseInit): NextResponse<T> {
  const headers = new Headers(init?.headers);
  headers.set("Cache-Control", "private, no-store");
  return NextResponse.json(body, {
    ...init,
    headers,
  });
}

/**
 * Invalidate Next.js server-side cached dashboard routes after a mutation so
 * subsequent RSC navigations and hard reloads render fresh database state.
 */
export function revalidateDashboardRoutes() {
  revalidatePath("/app", "layout");
}
