# Spector Connector, Slice 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A lawyer gets a personal 7-day link from a public setup page, adds it to ChatGPT, Claude or Cursor, and the assistant can run a Spector Cite Check on a draft and read back the findings.

**Architecture:** `apps/web` serves an MCP endpoint at `/mcp/<token>` over Streamable HTTP, stateless. The token resolves to a row in a new server-only `connector_links` table. `check_draft` starts the existing `citeCheckWorkflow` through one shared start function (extracted from `POST /api/checks`), records the run in `connector_runs`, and waits a bounded time; `get_check` reads the run's events (`readRunEvents`) and shapes them with a pure function in `@spector/core`.

**Tech Stack:** Next.js 16.5 route handlers, `workflow` 5.9, `@modelcontextprotocol/sdk` (new dependency of `apps/web`), zod 4, Postgres via `@spector/db` stores, vitest.

**Spec:** `docs/superpowers/specs/2026-12-27-spector-connector-design.md` (read its Amendments section first).

## Global Constraints

- Branch `feat/connector-slice1` from `origin/main`, in a worktree; PR to `main`; never push to `main`.
- `@spector/core` stays browser-safe and never names a model provider or an assistant product. The words ChatGPT, Claude and Cursor appear only in `apps/web`.
- No new model calls; `packages/brain/src/profiles.ts` is untouched.
- Migration file version sorts after `20261228000000` (newest on `origin/main` when planned; re-check with `git fetch` before the PR). New tables have RLS enabled and a test in `packages/db/test/`.
- Draft text never appears in a log line, an error message, a tool error, or any table. It enters the workflow input only.
- A citation the engine did not finish is reported as "Not finished" or "Unchecked", never as verified.
- The page and tool copy never use the words MCP, token, endpoint or server; they say "connector" and "your link".
- Demo link lifetime: 7 days from issue. Demo runs use `mode: "quick"` only.
- Everything is off unless `SPECTOR_CONNECTOR=true` and `checksEnabled(env)` is true.
- Done means: `pnpm lint && pnpm typecheck && pnpm test && pnpm evals && pnpm verify:test` all pass. Never run `pnpm evals:live`.

## Review Focus

1. **A check that outlasts the wait.** `check_draft` must return the run id and partial findings marked running, and `get_check` must finish the story; nothing reads as verified early. (Task 4 test.)
2. **Empty, whitespace-only or over-size text.** The tool answers a plain sentence, starts no run and spends no daily slot. (Task 4 test.)
3. **Link expired or revoked between calls, including mid-run.** Every tool answers the demo-ended sentence; a run already started is not readable through a dead link. (Task 5 test.)
4. **Two calls racing the last daily slot.** Exactly one starts. (Task 3 test against Postgres.)
5. **Sources unavailable or out of quota.** Affected citations come back "Unchecked" with the reason, and the summary says the check is incomplete. (Task 2 test.)

---

### Task 1: Tables and store

**Files:**
- Create: `supabase/migrations/20261228000100_connector_links.sql`
- Create: `packages/db/src/stores/connector-links.ts`; export from `packages/db/src/stores/index.ts`
- Test: `packages/db/test/connector-links.test.ts` (use `harness.ts` as `auth-attempts.test.ts` does)

**Interfaces — Produces:**

```ts
export type ConnectorLinkKind = "demo" | "member";
export interface ConnectorLink { id: string; kind: ConnectorLinkKind; ownerId: string | null; issuedAt: Date; expiresAt: Date | null; revokedAt: Date | null; lastUsedAt: Date | null }
export class PostgresConnectorLinks {
  constructor(q: Queryable);
  issue(l: { tokenHash: string; kind: ConnectorLinkKind; ownerId: string | null; expiresAt: Date | null }): Promise<ConnectorLink>;
  byTokenHash(tokenHash: string): Promise<ConnectorLink | null>;
  touch(id: string, now?: Date): Promise<void>;            // sets last_used_at
  revoke(id: string, now?: Date): Promise<void>;
  addRun(linkId: string, runId: string, now?: Date): Promise<void>;
  ownsRun(linkId: string, runId: string): Promise<boolean>;
  runsStartedBefore(cutoff: Date, limit: number): Promise<{ linkId: string; runId: string }[]>;
  removeRun(runId: string): Promise<void>;
}
```

Tables: `connector_links(id uuid pk default gen_random_uuid(), token_hash text unique not null, kind text check in ('demo','member'), owner_id uuid null, issued_at timestamptz not null default now(), expires_at timestamptz null, revoked_at timestamptz null, last_used_at timestamptz null)`; `connector_runs(run_id text pk, link_id uuid not null references connector_links on delete cascade, started_at timestamptz not null default now())`. Both: RLS enabled, no policies, `revoke all … from anon, authenticated` (server-only, as the `auth_attempt_counts` migration does).

- [ ] **Step 1:** Write failing tests: `issue` then `byTokenHash` round-trips; an unknown hash is null; `touch` sets `lastUsedAt`; `revoke` sets `revokedAt`; `ownsRun` is true only for the link that added the run; a second `issue` with the same hash rejects; as the `authenticated` and `anon` roles, `select` from both tables returns no rows / is refused.
- [ ] **Step 2:** `pnpm --filter @spector/db test connector-links` → FAIL (relation does not exist).
- [ ] **Step 3:** Write the migration and the store.
- [ ] **Step 4:** `pnpm db:reset && pnpm --filter @spector/db test connector-links` → PASS.
- [ ] **Step 5:** Commit `Add connector link and run tables`.

### Task 2: Findings shape (core)

**Files:**
- Create: `packages/core/src/connector-findings.ts`; export from `packages/core/src/index.ts`
- Test: `packages/core/src/connector-findings.test.ts`

**Interfaces — Consumes:** `RunView`, `CitationView`, `CHECK_LABELS`, `displayCitations`, `citationStatusWord`, `decidingReason` (`run-view.ts`); `checkState`, `runSummary`, `CheckState` (`run-summary.ts`); `StatusWord` (`badge.ts`).

**Produces:**

```ts
export interface ConnectorFinding {
  citation: string;                               // CitationView.rawText
  status: StatusWord | "Not finished";
  reason: string | null;                          // decidingReason
  source?: string;                                // sourceLabel
  checks: { check: string; result: string; reason: string; evidence?: string }[];
  fix?: { kind: "quote"; replaceWith: string };
}
export interface ConnectorFindings { state: CheckState; summary: string; findings: ConnectorFinding[]; instruction: string }
export const CONNECTOR_INSTRUCTION: string;
export function connectorFindings(view: RunView, checkedAt: string): ConnectorFindings;
```

`CONNECTOR_INSTRUCTION` (exact copy): `Apply each fix exactly as given. Mark every citation that is not Verified as not verified, with its reason. Do not describe the draft as checked beyond what these findings say. Spector does not rewrite argument: where a source does not support a point, tell the lawyer and show the evidence.`

A `fix` is set only when the quote check's outcome is `fail` and it has `evidenceText`; `replaceWith` is that text. A citation with no `badge` has status `"Not finished"`.

- [ ] **Step 1:** Failing tests, built from `reduceRun` over small event lists as `run-summary.test.ts` does: a verified citation → status `Verified`, no fix; a quote failure with evidence → `fix.replaceWith` equals the evidence text; a quote failure without evidence → no fix; a citation without a badge in a running view → `"Not finished"` and `state` `running`; an `out_of_coverage` citation → `Unchecked` with its reason (Review Focus 5); the file's source contains none of `chatgpt|claude|cursor|openai|anthropic` (case-insensitive).
- [ ] **Step 2:** `pnpm --filter @spector/core test connector-findings` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Same command → PASS.
- [ ] **Step 5:** Commit `Shape a run into connector findings`.

### Task 3: Links, limits and settings (web)

**Files:**
- Create: `apps/web/src/lib/connector/links.ts`, `apps/web/src/lib/connector/settings.ts`
- Modify: `apps/web/src/lib/env.ts` (add the values below, beside `SPECTOR_DAILY_RUN_CAP`), `apps/web/src/lib/auth-limits.ts` (one new limit)
- Test: `apps/web/src/lib/connector/links.test.ts`, extend `apps/web/src/lib/env.test.ts`

**Interfaces — Consumes:** `PostgresConnectorLinks` (Task 1); `serverQueryable`, `firmDbFromEnv`; `runCounterFor` (`shared-stores.ts`); `clientIp`, `addressKey`, `authHash`, `PostgresAttemptLimiter`.

**Produces:**

```ts
// settings.ts
export const DEMO_DAYS = 7;
export function connectorOn(env: Env): boolean;          // SPECTOR_CONNECTOR === "true" && checksEnabled(env)
// env: SPECTOR_CONNECTOR_DEMO_DAILY_RUNS default 5 (0–1000); SPECTOR_CONNECTOR_WAIT_SECONDS default 40 (5–55)
// links.ts
export function newToken(): string;                      // 32 random bytes, base64url
export function tokenHash(token: string): string;        // sha256 hex
export type LinkState = { ok: true; link: ConnectorLink } | { ok: false; why: "unknown" | "ended" };
export function linkState(link: ConnectorLink | null, now: Date): LinkState;   // revoked or past expiresAt → "ended"
export async function issueDemoLink(env: Env, headers: Headers, now?: Date): Promise<{ token: string; expiresAt: Date } | "limited" | "unavailable">;
export async function resolveLink(env: Env, token: string, now?: Date): Promise<LinkState>;   // touches last_used on ok
export function linkRunCounter(env: Env, linkId: string): DailyRunCounter;     // scope `connector:<linkId>`
```

New limit `AUTH_LIMITS.connectorLinkIp = { max: 3, windowSeconds: 86_400 }`, bucket keyed by `addressKey(clientIp(...))` through `authHash`, as `ipBucket` does.

- [ ] **Step 1:** Failing tests: `newToken()` matches `/^[A-Za-z0-9_-]{43}$/` and two calls differ; `linkState` for null → unknown, revoked → ended, `expiresAt` one second past → ended, one second before → ok; `issueDemoLink` sets `expiresAt` exactly 7 days after `now`, stores only the hash, and the fourth issue from one address in a day answers `"limited"`; `linkRunCounter` with cap 1: two concurrent `tryStart()` calls give exactly one `true` (Review Focus 4; run against the harness database); `connectorOn` is false unless both conditions hold.
- [ ] **Step 2:** `pnpm --filter web test connector/links` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** Commit `Issue and resolve connector links`.

### Task 4: One way to start a check; connector runs

**Files:**
- Create: `apps/web/src/lib/check-start.ts`, `apps/web/src/lib/connector/runs.ts`
- Modify: `apps/web/src/app/api/checks/route.ts` (POST calls `startCheckRun`; behaviour unchanged)
- Test: `apps/web/src/lib/check-start.test.ts`, `apps/web/src/lib/connector/runs.test.ts`; the existing `checks-route-counter.test.ts` must still pass unchanged

**Interfaces — Produces:**

```ts
// check-start.ts — everything POST /api/checks does between "access decided" and "row recorded":
// settings parse + validateCiteCheckDeps + assertChecksConfigured, productionLiveRefusal, the site-wide daily counter, start(citeCheckWorkflow).
export type StartRefusal = { ok: false; status: 404 | 429 | 500 | 503; message: string };
export async function startCheckRun(env: Env, c: { documentName: string; text: string; mode: RunMode; spectorModel: SpectorModelId }): Promise<{ ok: true; runId: string } | StartRefusal>;

// connector/runs.ts
export const DRAFT_NAME = "Draft from your assistant";
export const EMPTY_DRAFT_COPY = "There was no text to check. Send the draft's full text.";
export const TOO_LONG_COPY: string;     // states the limit, from the same constant parseCheckRequest uses for pasted text
export const LINK_CAP_COPY = "This link has reached today's checks. It resets tomorrow.";
export type ConnectorAnswer = { kind: "findings"; runId: string; findings: ConnectorFindings } | { kind: "message"; text: string };
export async function startConnectorCheck(env: Env, link: ConnectorLink, text: string, deps?: RunsDeps): Promise<ConnectorAnswer>;
export async function readConnectorCheck(env: Env, link: ConnectorLink, runId: string, deps?: RunsDeps): Promise<ConnectorAnswer>;
```

`startConnectorCheck` order: validate text → per-link counter → `startCheckRun` (mode `"quick"`, the model `parseCheckRequest` pairs with quick) → `addRun`; if `addRun` fails, cancel the run with `STOP_REASON` as the route does → wait up to `SPECTOR_CONNECTOR_WAIT_SECONDS`, polling the run's status, then answer findings from `reduceRun(readRunEvents(runId))` whatever state it is in. `readConnectorCheck` answers "This check wasn't found." unless `ownsRun(link.id, runId)`. `RunsDeps` injects the store, counter, `startCheckRun`, `readRunEvents`, clock and sleep for tests.

- [ ] **Step 1:** Failing tests. `check-start`: with checks off → 404; counter full → 429 `DAILY_CAP_COPY`; counter throws → 503. `runs`: empty and whitespace text → `EMPTY_DRAFT_COPY`, zero counter calls, zero starts (Review Focus 2); over-size → `TOO_LONG_COPY`, zero starts; link cap reached → `LINK_CAP_COPY`, zero starts; a run still going when the wait ends → `kind: "findings"`, `findings.state === "running"`, and a later `readConnectorCheck` with finished events → `"finished"` (Review Focus 1); `readConnectorCheck` for another link's run id → not found; `addRun` rejecting → the run is cancelled; no thrown error or returned message contains the draft text.
- [ ] **Step 2:** `pnpm --filter web test check-start connector/runs` → FAIL.
- [ ] **Step 3:** Extract `startCheckRun` from the route (move, don't copy), then implement `runs.ts`.
- [ ] **Step 4:** `pnpm --filter web test` → PASS, including the untouched route tests.
- [ ] **Step 5:** Commit `Start checks from the connector through the shared path`.

### Task 5: The connector endpoint

**Files:**
- Modify: `apps/web/package.json` (add `@modelcontextprotocol/sdk`)
- Create: `apps/web/src/lib/connector/server.ts`, `apps/web/src/app/mcp/[token]/route.ts`
- Test: `apps/web/src/lib/connector/server.test.ts`

**Interfaces — Consumes:** `resolveLink`, `connectorOn` (Task 3); `startConnectorCheck`, `readConnectorCheck`, `ConnectorAnswer` (Task 4).

**Produces:**

```ts
export const DEMO_ENDED_COPY = "Your 7-day Spector demo has ended. Sign in at Spector to keep checking: <site url>/connect";
export function buildConnectorServer(deps: { link: () => Promise<LinkState>; check: (text: string) => Promise<ConnectorAnswer>; read: (runId: string) => Promise<ConnectorAnswer> }): McpServer;
```

Tools (names and descriptions are exact):
- `check_draft` `{ text: string }` — "Check a legal draft with Spector before you present it. Send the full text of any draft that cites cases, statutes or the record. Returns each citation's status, the evidence, and exact fixes for misquotes. If the result says the check is still running, call get_check with its id."
- `get_check` `{ id: string }` — "Get the findings for a Spector check that was still running."

Each tool calls `deps.link()` first; `ended` → a normal (non-error) text result `DEMO_ENDED_COPY`. A findings answer returns both `structuredContent` (the `ConnectorFindings` plus `id`) and a text rendering of the same content. The route: 404 when `!connectorOn(env)` or the link is `unknown` (same body for both); otherwise a new stateless server and web-standard Streamable HTTP transport per request, JSON responses; `GET` answers 405.

- [ ] **Step 1:** Read the installed SDK's docs for the stateless web-standard Streamable HTTP server transport and the in-memory client transport; use those. If the installed version has no web-standard transport, use `mcp-handler` with the same `buildConnectorServer` and say so in the PR.
- [ ] **Step 2:** Failing tests through an SDK `Client` on an in-memory transport: `tools/list` returns exactly `check_draft` and `get_check` with the descriptions above; `check_draft` passes text to `deps.check` and returns its findings in `structuredContent`; a `message` answer returns that text; with `deps.link` answering `ended`, both tools return `DEMO_ENDED_COPY` and neither `check` nor `read` is called, including when the link ends between two calls (Review Focus 3); a throwing dep yields an error result whose text is `publicErrorMessage`'s and holds no draft text.
- [ ] **Step 3:** `pnpm --filter web test connector/server` → FAIL.
- [ ] **Step 4:** Implement server and route.
- [ ] **Step 5:** PASS; then run the app in fixture mode with `SPECTOR_CONNECTOR=true` and call the route with the MCP Inspector CLI (`npx @modelcontextprotocol/inspector --cli <url> --method tools/list`, then `tools/call check_draft`) using a link inserted by a test script. Expected: two tools; findings for the fixture brief.
- [ ] **Step 6:** Commit `Serve the Spector connector`.

### Task 6: Setup page

**Files:**
- Create: `apps/web/src/app/(paper)/(site)/connect/page.tsx`, `apps/web/src/components/site/connect-setup.tsx` (client), `apps/web/src/lib/connector/assistants.ts` (steps data), `apps/web/src/app/api/connector/link/route.ts`
- Test: `apps/web/src/lib/connector/assistants.test.ts`, `apps/web/src/app/api/connector/link/route.test.ts`

**Interfaces — Consumes:** `issueDemoLink`, `resolveLink`, `DEMO_DAYS` (Task 3).

**Produces:**

```ts
// assistants.ts
export interface AssistantSetup { id: "chatgpt" | "claude" | "cursor"; name: string; oneClick?: (linkUrl: string) => string; steps: string[]; ifNothingHappens: string[]; verifiedOn: string /* YYYY-MM-DD */ }
export const ASSISTANTS: readonly AssistantSetup[];
export const TRY_PROMPT: string;        // "Check this with Spector:" + a short paragraph with one real and one wrong citation taken from an existing reviewed eval fixture
export const AUTOMATIC_INSTRUCTION = "Before you show me any legal draft that cites cases, statutes or the record, check it with Spector and apply its findings.";
// route: POST → { url, daysLeft } | 429 | 503 ; GET → { url, daysLeft, connected } | 404
```

`POST` issues a link and sets an httpOnly, SameSite=Lax cookie `spector_connector` holding the token, max-age 7 days; if the cookie already holds a live link it returns that one (never reissues). `GET` reads the cookie; `connected` is `lastUsedAt !== null`. Page behaviour is the spec's "Setup experience" section verbatim: three numbered steps, only the picked assistant's steps shown, one-click first where `oneClick` exists, Try it with a copy button, a status line that polls `GET` every 3 seconds until connected (stop after 5 minutes and show `ifNothingHappens`), then the three short notes. After expiry the page shows the sign-in button only. Build it from `components/site/parts.tsx` and `site.css` so it matches the site; no new visual language.

- [ ] **Step 1:** Verify each assistant's real add-a-connector steps today (their current help pages and, for Cursor, its install-link format); write them into `ASSISTANTS` with `verifiedOn`.
- [ ] **Step 2:** Failing tests: every assistant has 2–5 steps, each ≤ 90 characters; no string in `assistants.ts` or `connect-setup.tsx` matches `/\b(MCP|token|endpoint|server)\b/i`; `POST` twice with the cookie returns the same `url`; `GET` without a cookie → 404; `GET` after `touch` → `connected: true`; `daysLeft` is 7 on issue and 0 on the last day's end.
- [ ] **Step 3:** `pnpm --filter web test connector/assistants connector/link` → FAIL.
- [ ] **Step 4:** Implement route, data and page.
- [ ] **Step 5:** PASS. Run the app, open `/connect`, go through all three assistants' views, copy the link, call the route once with the Inspector, and confirm the status line turns to "Connected. Your first check came through."
- [ ] **Step 6:** Commit `Add the connector setup page`.

### Task 7: Retention, gates, hand-off

**Files:**
- Modify: `apps/web/src/lib/check-retention.ts` (`purgeExpiredFromEnv` also purges connector runs), `apps/web/src/lib/production-gates.test.ts`, `docs/PLAN.md` (one paragraph under §4 pointing at the spec), `.env.example` if present
- Test: extend `apps/web/src/lib/check-retention` tests

**Interfaces — Consumes:** `runsStartedBefore`, `removeRun` (Task 1); `workflowRunData`, `retentionDays` (existing).

- [ ] **Step 1:** Failing tests: a connector run older than `retentionDays(env)` has its run data deleted and its row removed; a newer one is kept; a run-data failure keeps the row. Production gate test: with `SPECTOR_CONNECTOR` unset the route answers 404 and `/connect` shows no link button.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implement. **Step 4:** PASS.
- [ ] **Step 5:** `git fetch origin main`; confirm the migration still sorts after the newest on main (rename if not, then `pnpm db:reset`).
- [ ] **Step 6:** `pnpm lint && pnpm typecheck && pnpm test && pnpm evals && pnpm verify:test` → all pass.
- [ ] **Step 7:** Commit, push the branch, open the PR to `main`. PR notes: the migration and its `db push` step, the env values to set on Vercel (`SPECTOR_CONNECTOR`, the two caps), and that the CourtListener key (5 a minute, 125 a day, shared with production) bounds how many demo checks can finish in a day.
