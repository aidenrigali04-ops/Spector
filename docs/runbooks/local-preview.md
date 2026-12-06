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

## If something looks wrong

- "Citation checking isn't open yet": `SPECTOR_CHECKS_ENABLED` is not `true` in the web app's environment.
- A check that never finishes, or every citation "Needs review": the verify service is not running on 8787, or `SPECTOR_VERIFY_URL` points elsewhere.
- Port 3000 or 8787 is taken: stop the other process (or use another port in both commands, and set `SPECTOR_VERIFY_URL` to match).

Never run `pnpm evals:live` for this; it spends real money and needs the owner's yes.
