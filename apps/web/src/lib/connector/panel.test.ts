import { describe, expect, it } from "vitest";
import { PANEL_MIME, PANEL_URI, panelFor, panelPage } from "./panel";

const url = (q = "") => new URL(`https://spector.example/mcp/abc${q}`);

describe("the review panel's test page", () => {
  it("shows only on a link that asks for it, unless the setting says always or never", () => {
    expect(panelFor({}, url())).toBe(false);
    expect(panelFor({}, url("?panel=1"))).toBe(true);
    expect(panelFor({ SPECTOR_CONNECTOR_PANEL: "off" }, url("?panel=1"))).toBe(false);
    expect(panelFor({ SPECTOR_CONNECTOR_PANEL: "on" }, url())).toBe(true);
    expect(panelFor({ SPECTOR_CONNECTOR_PANEL: "nonsense" }, url())).toBe(false);
  });

  it("is one small file that asks the network for nothing and writes values as text", () => {
    const page = panelPage();
    expect(page.startsWith("<!doctype html>")).toBe(true);
    expect(page).not.toMatch(/https?:\/\//);
    expect(page).not.toMatch(/\b(src|href)=|fetch\(|XMLHttpRequest|innerHTML|import\(/);
    expect(page.match(/<script>/g)).toHaveLength(1);
    expect(Buffer.byteLength(page)).toBeLessThan(100_000);
    expect(PANEL_URI).toBe("ui://spector/review-v1.html");
    expect(PANEL_MIME).toBe("text/html;profile=mcp-app");
  });

  it("runs: the script parses", () => {
    const script = panelPage().split("<script>")[1]!.split("</script>")[0]!;
    expect(() => new Function(script)).not.toThrow();
  });

  it("greets the assistant's app, then shows the result the app hands it", () => {
    const script = panelPage().split("<script>")[1]!.split("</script>")[0]!;
    const els = new Map<string, { textContent: string; children: { textContent: string }[]; appendChild(c: { textContent: string }): void }>();
    const el = (id: string) => {
      if (!els.has(id)) els.set(id, { textContent: "", children: [], appendChild(c) { this.children.push(c); } });
      return els.get(id)!;
    };
    const sent: { id?: number; method?: string; params?: unknown; result?: unknown }[] = [];
    const parent = { postMessage: (m: (typeof sent)[number]) => void sent.push(m) };
    let onMessage: (e: { source: unknown; data: unknown }) => void = () => undefined;
    const window = { parent, addEventListener: (type: string, fn: typeof onMessage) => void (type === "message" && (onMessage = fn)) };
    const document = { getElementById: el, createElement: () => ({ textContent: "" }), documentElement: { scrollWidth: 300, scrollHeight: 200 } };
    new Function("window", "document", script)(window, document);

    const hello = sent.find((m) => m.method === "ui/initialize")!;
    expect(hello).toMatchObject({ jsonrpc: "2.0", id: 1, params: { protocolVersion: "2026-01-26" } });
    onMessage({ source: parent, data: { jsonrpc: "2.0", id: 1, result: { protocolVersion: "2026-01-26", hostInfo: { name: "Host", version: "1" } } } });
    expect(sent.some((m) => m.method === "ui/notifications/initialized")).toBe(true);

    // A message from anywhere but the app is ignored.
    onMessage({ source: {}, data: { jsonrpc: "2.0", method: "ui/notifications/tool-result", params: { structuredContent: { summary: "FORGED", findings: [] } } } });
    expect(el("summary").textContent).toBe("");
    onMessage({ source: parent, data: { jsonrpc: "2.0", method: "ui/notifications/tool-input", params: { arguments: { text: "abcde" } } } });
    onMessage({ source: parent, data: { jsonrpc: "2.0", method: "ui/notifications/tool-result", params: { structuredContent: { summary: "1 of 2 citations need a look. <b>x</b>", findings: [{}, {}], state: "done" } } } });
    expect(el("summary").textContent).toBe("1 of 2 citations need a look. <b>x</b>");
    expect(el("count").textContent).toBe("2 citations in the report");
    const notes = el("notes").children.map((c) => c.textContent);
    expect(notes).toContain("The app answered the start-up message: Host 1, protocol 2026-01-26.");
    expect(notes).toContain("The document's text arrived: 5 characters.");
    expect(sent.some((m) => m.method === "ui/notifications/size-changed")).toBe(true);
    // A request from the app (a ping) is answered.
    onMessage({ source: parent, data: { jsonrpc: "2.0", id: 9, method: "ping" } });
    expect(sent.at(-1)).toMatchObject({ id: 9, result: {} });
  });

});
