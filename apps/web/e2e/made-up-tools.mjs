/*
 * Loaded into the integrations specs' server before the app (playwright.config.ts): what it would ask WorkOS or HubSpot
 * goes to the made-up ones the spec runs (integrations-support.ts), so a test never reaches either.
 */
const to = process.env.SPECTOR_E2E_TOOLS_URL;
const MADE_UP = new Set(["api.workos.com", "api.hubapi.com"]);
const real = globalThis.fetch;
if (to)
  globalThis.fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (!MADE_UP.has(url.hostname)) return real(input, init);
    const there = `${to}/${url.hostname}${url.pathname}${url.search}`;
    return real(input instanceof Request ? new Request(there, input) : there, init);
  };
