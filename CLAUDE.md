# Working in the Specter repo

Read [docs/PLAN.md](docs/PLAN.md) first. It is the source of truth for architecture, phases and quality gates.

## Conventions
- pnpm workspaces + Turborepo. Internal packages export TypeScript source (`exports: ./src/index.ts`); Turbopack compiles them.
- `@specter/brain` is server-only (`import "server-only"`). Never import it from a client component.
- `@specter/core` must stay browser-safe and must never mention model providers (a test enforces this).
- Call Claude through the Anthropic SDK in `packages/brain/src/providers/anthropic.ts` only. Use adaptive thinking with an explicit effort, structured outputs, and refusal fallbacks where the model supports them.
- Provider model ids live only in `packages/brain/src/profiles.ts`. Change them only with an eval run.
- Database changes are new files in `supabase/migrations/`, never edits to applied migrations. Every new table needs RLS and a test in `packages/db/test/`.
- Eval cases need `source` and `reviewed`. Only reviewed cases count toward gates or published numbers.
- Python: `services/verify`, managed with uv; ruff for lint and format.
- Deploys: `apps/web/vercel.json` deletes `node_modules` and runs `pnpm install --frozen-lockfile` on every Vercel build. Keep it: a restored `node_modules` cache once hid a dependency and broke production (2026-12-04).

## Before you say something is done
`pnpm lint && pnpm typecheck && pnpm test && pnpm evals && pnpm verify:test`
