# PrepAloud

Voice AI mock interview platform.

## Repository Layout

- `web/` — Next.js App Router application (landing page, dashboard, interview UI, and main backend). Uses `app/` directly (no `src/` directory), HeroUI v3, Tailwind CSS v4, Zod, and Drizzle ORM (`web/db/` + `web/drizzle/`).
- `docker-compose.yml` — local PostgreSQL 17, fake-gcs-server, and LiveKit server (`ws://localhost:7880`).
- `agent/` — Python Voice AI worker (LiveKit Agents + Gemini cascaded stack) managed with `uv` and registered in `pnpm-workspace.yaml`.
- `infra/` — Terraform IaC (`infra/terraform/`) for GCP (Cloud Run, Cloud SQL Postgres 17, Artifact Registry, Secret Manager, GCS) and Cloudflare DNS (`prepaloud.com`).

## Common Commands (run from repo root)

- `pnpm dev` — start the Next.js dev server (`web/`)
- `pnpm dev:agent` — start the LiveKit voice agent worker (`agent/`) in `dev` mode
- `pnpm dev:agent:console` — run the voice agent locally in `console` mode (mic/speakers)
- `pnpm build` — production build across workspace packages
- `pnpm lint` — run ESLint (`web/`) and Ruff (`agent/`) across workspace packages
- `pnpm typecheck` — run TypeScript (`web/`) and mypy (`agent/`) across workspace packages
- `pnpm test:agent` — run Python unit tests (`pytest`) in `agent/`
- `pnpm check` — run lint + typecheck
- `pnpm db:up` / `pnpm db:down` — start/stop local Docker Compose services (Postgres, fake-GCS, LiveKit)
- `pnpm db:generate` / `pnpm db:migrate` / `pnpm db:push` / `pnpm db:studio` — Drizzle ORM schema & migration commands

## Dashboard Data Freshness & Next.js 16 `<Activity>` Rules

`web/next.config.ts` enables `cacheComponents: true` and `partialPrefetching: true`. In Next.js 16, visited routes stay mounted under React `<Activity mode="hidden">` instead of unmounting, so plain `useState(initialData)` will serve stale data when navigating back and forth between dashboard pages. Follow these rules for all current and future dashboard APIs/pages (Resumes, Jobs, Sessions, etc.):

- **Shared live client state**: Never copy server-passed lists into isolated `useState(initialData)`. Subscribe via `useLiveResource` (`web/lib/live-resource.ts`) / `web/lib/use-dashboard-resources.ts` so all visible and `<Activity>`-hidden routes stay in sync instantaneously and revalidate on `<Activity>` show & tab focus.
- **API response headers & revalidation**: Use `noStoreJson` (`Cache-Control: private, no-store`) and call `revalidateDashboardRoutes()` after mutations (`web/lib/api-response.ts`), and call `router.refresh()` in client mutation handlers.
- **Transient UI cleanup**: Reset open modals, popovers, and transient error banners in `useLayoutEffect` cleanup so they don't reappear when `<Activity>` restores a hidden route.
- **File previews**: Never point an `<iframe>` directly at an authenticated API route that can return JSON errors; fetch with `cache: "no-store"`, verify `response.ok` and `Content-Type`, and render via a Blob URL with a clean error fallback.

## Notes

- Keep Next.js-specific agent instructions in `web/AGENTS.md` intact.
- `agent/` is registered in `pnpm-workspace.yaml` with a zero-dependency shim `agent/package.json` wrapping `uv run` scripts.
