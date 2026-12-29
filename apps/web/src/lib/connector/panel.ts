import { ConnectorEnv } from "@/lib/env";

type Env = Record<string, string | undefined>;

/**
 * The review panel: a page Spector serves that an assistant's app shows inside the conversation (an MCP App).
 * This is step 0 of docs/superpowers/plans/2026-12-28-connector-review-panel.md: a test page that prints a
 * check's summary and what the assistant's app handed it, to learn which assistants show a panel at all.
 *
 * The page is one file with its script and styles inline. It asks the network for nothing, and it writes
 * every value as text, never as markup.
 */
export const PANEL_URI = "ui://spector/review-v1.html";
export const PANEL_MIME = "text/html;profile=mcp-app";

/** What `check_document` carries so an assistant's app knows which page to show: the standard key, and the two older spellings some apps still read. */
export const PANEL_TOOL_META = { ui: { resourceUri: PANEL_URI }, "ui/resourceUri": PANEL_URI, "openai/outputTemplate": PANEL_URI };

/**
 * Whether this request's link shows the panel. `SPECTOR_CONNECTOR_PANEL` is `off` (never), `on` (every link) or,
 * unset, `test`: only a link whose address ends `?panel=1`, so the test page reaches nobody who did not ask for it.
 */
export function panelFor(env: Env, url: URL): boolean {
  const mode = ConnectorEnv.parse(env).SPECTOR_CONNECTOR_PANEL;
  return mode === "on" || (mode === "test" && url.searchParams.get("panel") === "1");
}

const SCRIPT = String.raw`(function () {
  var notes = document.getElementById("notes");
  function note(text) {
    var li = document.createElement("li");
    li.textContent = text;
    notes.appendChild(li);
    size();
  }
  function put(id, text) {
    document.getElementById(id).textContent = text;
  }
  function send(message) {
    message.jsonrpc = "2.0";
    window.parent.postMessage(message, "*");
  }
  function size() {
    var el = document.documentElement;
    send({ method: "ui/notifications/size-changed", params: { width: el.scrollWidth, height: el.scrollHeight } });
  }
  function show(result, how) {
    var s = result && typeof result === "object" ? result.structuredContent || result : null;
    if (!s || typeof s.summary !== "string") {
      note("A result arrived (" + how + ") without a check's summary.");
      return;
    }
    put("summary", s.summary);
    var n = Array.isArray(s.findings) ? s.findings.length : 0;
    put("count", n + (n === 1 ? " citation" : " citations") + " in the report" + (s.state === "running" ? ", still running" : ""));
    note("The check's result arrived (" + how + ").");
  }
  window.addEventListener("message", function (event) {
    if (event.source !== window.parent) return;
    var m = event.data;
    if (!m || m.jsonrpc !== "2.0") return;
    if (m.id === 1 && !m.method) {
      if (m.error) {
        note("The app refused the start-up message.");
        return;
      }
      var host = (m.result && m.result.hostInfo) || {};
      note("The app answered the start-up message: " + (host.name || "no name") + " " + (host.version || "") + ", protocol " + ((m.result && m.result.protocolVersion) || "not given") + ".");
      send({ method: "ui/notifications/initialized" });
      size();
      return;
    }
    if (m.method === "ui/notifications/tool-result") return show(m.params, "standard message");
    if (m.method === "ui/notifications/tool-input") {
      var text = m.params && m.params.arguments && m.params.arguments.text;
      return note("The document's text arrived: " + (typeof text === "string" ? text.length + " characters." : "not as text."));
    }
    if (m.method && m.id !== undefined) send({ id: m.id, result: {} });
  });
  var me = { name: "spector-review", version: "0.0.1" };
  send({ id: 1, method: "ui/initialize", params: { protocolVersion: "2026-01-26", clientInfo: me, appInfo: me, capabilities: {}, appCapabilities: {} } });
  if (window.openai) {
    note("ChatGPT's own bridge is present.");
    if (window.openai.toolOutput) show(window.openai.toolOutput, "ChatGPT's bridge");
    window.addEventListener("openai:set_globals", function () {
      if (window.openai.toolOutput) show(window.openai.toolOutput, "ChatGPT's bridge, later");
    });
  }
  note("The page's script ran.");
})();`;

/** The test page. */
export function panelPage(): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Spector review</title>
<style>
:root { color-scheme: light dark; }
body { margin: 0; padding: 16px; font: 14px/1.5 system-ui, sans-serif; }
h1 { margin: 0 0 4px; font-size: 16px; }
p { margin: 0 0 8px; }
.tag { font-size: 12px; opacity: 0.7; }
ul { margin: 8px 0 0; padding-left: 18px; font-size: 12px; opacity: 0.8; }
</style>
</head>
<body>
<h1>Spector review panel</h1>
<p class="tag">Test page. If you can read this inside the conversation, the assistant shows Spector's panels.</p>
<p id="summary">Waiting for the check's result.</p>
<p id="count" class="tag"></p>
<ul id="notes" aria-label="What this page received"></ul>
<script>${SCRIPT}</script>
</body>
</html>
`;
}
