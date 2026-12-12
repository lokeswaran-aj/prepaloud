# PrepAloud

Voice AI mock interview platform.

## Repository Layout

- `web/` — Next.js App Router application (landing page, dashboard, interview UI, and main backend). Uses `app/` directly (no `src/` directory), HeroUI v3, Tailwind CSS v4, Zod, and Drizzle ORM (`web/db/` + `web/drizzle/`).
- `docker-compose.yml` — local PostgreSQL 17 database service.
- `agent/` *(planned)* — Python Voice AI worker (LiveKit Agents / Pipecat) managed with `uv`.
- `infra/` — Terraform IaC (`infra/terraform/`) for GCP (Cloud Run, Cloud SQL Postgres 17, Artifact Registry, Secret Manager, GCS) and Cloudflare DNS (`prepaloud.com`).

## Common Commands (run from repo root)

- `pnpm dev` — start the Next.js dev server (`web/`)
- `pnpm build` — production build across workspace packages
- `pnpm lint` — run ESLint across workspace packages
- `pnpm typecheck` — run TypeScript typechecking (`tsc --noEmit`)
- `pnpm check` — run lint + typecheck
- `pnpm db:up` / `pnpm db:down` — start/stop local PostgreSQL via Docker Compose
- `pnpm db:generate` / `pnpm db:migrate` / `pnpm db:push` / `pnpm db:studio` — Drizzle ORM schema & migration commands

## Notes

- Keep Next.js-specific agent instructions in `web/AGENTS.md` intact.
- When `agent/` is added, register it in `pnpm-workspace.yaml` with a zero-dependency shim `agent/package.json` wrapping `uv run` scripts.
