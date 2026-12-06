# Run the app locally with sample data

Sample-data mode ("fixture mode") runs the whole check with recorded answers. It makes no paid calls and needs no API keys.

You need Node with pnpm, and `uv` (on your PATH, or set `UV_BIN`). Run `pnpm install` once from the repo root.

## Start it

1. Start the verify service on port 8787. From the repo root:

   ```
   cd services/verify
   uv run --frozen uvicorn spector_verify.app:app --host 127.0.0.1 --port 8787 --log-level warning
   ```

   Check it: `curl http://127.0.0.1:8787/health` answers `{"status":"ok"}`.

2. Start the web app on port 3000, listening on this computer only (`-H 127.0.0.1`; `pnpm dev` does the same). In a second terminal:

   ```
   cd apps/web
   SPECTOR_CHECKS_ENABLED=true SPECTOR_FIXTURE_MODE=true SPECTOR_VERIFY_URL=http://127.0.0.1:8787 pnpm next dev -H 127.0.0.1 --port 3000
   ```

   The local firm database and "Sign in as" work only in this development server. `next start` (a production server) turns them off, wherever it runs.

3. Open http://127.0.0.1:3000. Paste a brief (over 2,000 characters becomes a file chip) or add a file, and send.

## What you will see

- Answers come from recorded data, so the same brief gives the same result. A citation the recording doesn't cover can read "Not found" or "Needs review"; that is the sample data, not a bug.
- `/internal/design` shows the design system: tokens, type and spacing scales, every base component, and a recorded sample run.

## Signed out and signed in

The dashboard opens without an account (owner, 2026-12-06). Signed out you can use `/`, every shown screen and placeholder, History (`/checks`) and each check's page. Clients, Matters and Chats need an account: signed out they show "Sign in to use Clients." (or Matters, Chats) with Sign in and Create account, and their API routes answer 401.

- A signed-out visitor's checks are theirs alone. The first check sets a signed `spector_visitor` cookie (httpOnly, 30 days); History and Recent show only that browser's checks. Members never see a visitor's checks, and a visitor never sees a member's.
- "Sign in as" on `/sign-in` (under Local testing) moves that browser's visitor checks to the person who signs in, then drops the visitor cookie.
- The email and password forms on `/sign-in` and `/sign-up` are a preview: they do nothing yet. Real accounts arrive with the later database phase.
- To start over as a new visitor, clear the site's cookies (or use a private window).

## If something looks wrong

- "Citation checking isn't open yet": `SPECTOR_CHECKS_ENABLED` is not `true` in the web app's environment.
- A check that never finishes, or every citation "Needs review": the verify service is not running on 8787, or `SPECTOR_VERIFY_URL` points elsewhere.
- Port 3000 or 8787 is taken: stop the other process (or use another port in both commands, and set `SPECTOR_VERIFY_URL` to match).

Never run `pnpm evals:live` for this; it spends real money and needs the owner's yes.
