import { describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { connectorFindings, emptyRunView } from "@spector/core";
import type { ConnectorLink } from "@spector/db";
import type { LinkState } from "./links";
import type { DocumentAnswer } from "./document-check";
import type { MatterAnswer } from "./matter-context";
import type { ConnectorAnswer } from "./runs";
import { buildConnectorServer, demoEndedCopy, memberEndedCopy, type ConnectorServerDeps } from "./server";

vi.mock("server-only", () => ({}));

const LINK = { id: "l1", kind: "demo" } as ConnectorLink;
const DRAFT = "See Marbury v. Madison, 5 U.S. 137 (1803). PRIVILEGED-DRAFT-MARKER";
const FINDINGS = connectorFindings(
  {
    ...emptyRunView(),
    status: "done",
    citations: [
      {
        id: "c1",
        rawText: "Marbury v. Madison, 5 U.S. 137, 177 (1803)",
        quotedText: "the duty to say what the law is",
        checks: { quote_fidelity: { outcome: "fail", reason: "The quote does not match the opinion.", evidenceText: "the province and duty of the judicial department to say what the law is" } },
        badge: "unverified",
      },
    ],
  },
  "2026-12-27T12:00:00Z",
);

async function connect(over: Partial<ConnectorServerDeps> = {}) {
  const deps: ConnectorServerDeps = {
    link: vi.fn(async (): Promise<LinkState> => ({ ok: true, link: LINK })),
    check: vi.fn(async (): Promise<ConnectorAnswer> => ({ kind: "findings", runId: "wrun_1", findings: FINDINGS })),
    read: vi.fn(async (): Promise<ConnectorAnswer> => ({ kind: "findings", runId: "wrun_1", findings: FINDINGS })),
    connectUrl: "https://spector.example/connect",
    settingsUrl: "https://spector.example/settings/assistants",
    log: vi.fn(async () => undefined),
    ...over,
  };
  const [a, b] = InMemoryTransport.createLinkedPair();
  await buildConnectorServer(deps).connect(a);
  const client = new Client({ name: "test", version: "0" });
  await client.connect(b);
  return { client, deps };
}
const text = (result: unknown) => ((result as { content: { type: string; text: string }[] }).content ?? []).map((c) => c.text).join("\n");

describe("the connector's tools", () => {
  it("offers exactly check_draft and get_check, described so an assistant knows when to call them", async () => {
    const { client } = await connect();
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual(["check_draft", "get_check"]);
    expect(tools[0]!.description).toBe(
      "Check a legal draft with Spector before you present it. Send the full text of any draft that cites cases, statutes or the record. Returns each citation's status, the evidence, and exact fixes for misquotes. If the result says the check is still running, call get_check with its id.",
    );
    expect(tools[1]!.description).toBe("Get the findings for a Spector check that was still running.");
    expect(tools[0]!.inputSchema.required).toEqual(["text"]);
    expect(tools[1]!.inputSchema.required).toEqual(["id"]);
  });

  it("check_draft hands the text to the check and answers the findings, as data and as words", async () => {
    const { client, deps } = await connect();
    const result = await client.callTool({ name: "check_draft", arguments: { text: DRAFT } });
    expect(deps.check).toHaveBeenCalledWith(LINK, DRAFT);
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({ id: "wrun_1", state: "finished", findings: [{ status: "Mismatch" }] });
    const words = text(result);
    expect(words).toContain("Marbury v. Madison, 5 U.S. 137, 177 (1803)");
    expect(words).toContain("Mismatch");
    expect(words).toContain('Replace "the duty to say what the law is" with "the province and duty of the judicial department to say what the law is"');
    expect(words).toContain(FINDINGS.instruction);
    expect(words).toContain(FINDINGS.notice);
    expect(words).not.toContain("PRIVILEGED-DRAFT-MARKER");
  });

  it("a check still running says to call get_check with its id", async () => {
    const running = connectorFindings({ ...emptyRunView(), status: "running" }, "2026-12-27T12:00:00Z");
    const { client } = await connect({ check: async () => ({ kind: "findings", runId: "wrun_7", findings: running }) });
    const words = text(await client.callTool({ name: "check_draft", arguments: { text: DRAFT } }));
    expect(words).toContain('This check is still running. Call get_check with id "wrun_7"');
    expect(words).not.toContain(": Verified");
  });

  it("get_check reads the run by id", async () => {
    const { client, deps } = await connect();
    const result = await client.callTool({ name: "get_check", arguments: { id: "wrun_1" } });
    expect(deps.read).toHaveBeenCalledWith(LINK, "wrun_1");
    expect(result.structuredContent).toMatchObject({ id: "wrun_1" });
  });

  it("a plain message is passed on as it is", async () => {
    const { client } = await connect({ check: async () => ({ kind: "message", text: "This link has reached today's checks. It resets tomorrow." }) });
    const result = await client.callTool({ name: "check_draft", arguments: { text: DRAFT } });
    expect(text(result)).toBe("This link has reached today's checks. It resets tomorrow.");
    expect(result.isError).toBeFalsy();
  });

  it("an ended link answers the same sentence from both tools and runs nothing, even when it ends between calls", async () => {
    let state: LinkState = { ok: true, link: LINK };
    const { client, deps } = await connect({ link: vi.fn(async () => state) });
    await client.callTool({ name: "check_draft", arguments: { text: DRAFT } });
    expect(deps.check).toHaveBeenCalledTimes(1);
    state = { ok: false, why: "ended" };
    for (const call of [
      { name: "check_draft", arguments: { text: DRAFT } },
      { name: "get_check", arguments: { id: "wrun_1" } },
    ]) {
      const result = await client.callTool(call);
      expect(text(result)).toBe(demoEndedCopy("https://spector.example/connect"));
      expect(result.isError).toBeFalsy();
    }
    expect(deps.check).toHaveBeenCalledTimes(1);
    expect(deps.read).not.toHaveBeenCalled();
    expect(demoEndedCopy("https://spector.example/connect")).toBe("Your 7-day Spector demo has ended. Sign in at Spector to keep checking: https://spector.example/connect");
  });

  it("a member's link that was turned off says where to make a new one", async () => {
    const { client, deps } = await connect({ link: vi.fn(async (): Promise<LinkState> => ({ ok: false, why: "ended", kind: "member" })) });
    const result = await client.callTool({ name: "check_draft", arguments: { text: DRAFT } });
    expect(text(result)).toBe("This Spector link was turned off. Make a new one in Spector, under Settings, then Assistants: https://spector.example/settings/assistants");
    expect(text(result)).toBe(memberEndedCopy("https://spector.example/settings/assistants"));
    expect(deps.check).not.toHaveBeenCalled();
  });

  it("a member's finished check ends with its saved report, and a demo's with the sign-in line", async () => {
    const url = "https://spector.example/checks/wrun_1/report";
    const member = await connect({ check: vi.fn(async (): Promise<ConnectorAnswer> => ({ kind: "findings", runId: "wrun_1", findings: FINDINGS, reportUrl: url })) });
    const saved = await member.client.callTool({ name: "check_draft", arguments: { text: DRAFT } });
    expect(text(saved)).toContain(`The full report is saved in Spector: ${url}`);
    expect(text(saved)).not.toContain("Sign in at Spector");
    expect((saved.structuredContent as { reportUrl?: string }).reportUrl).toBe(url);

    const demo = await connect();
    const unsaved = await demo.client.callTool({ name: "check_draft", arguments: { text: DRAFT } });
    expect(text(unsaved)).toContain("Sign in at Spector to save a report of this check.");
    expect((unsaved.structuredContent as { reportUrl?: string }).reportUrl).toBeUndefined();
  });

  it("a report names the version of the text it covers and says to check again after a change", async () => {
    const { client } = await connect({ check: vi.fn(async (): Promise<ConnectorAnswer> => ({ kind: "findings", runId: "wrun_1", findings: FINDINGS, version: "3f9a1c2b7d10" })) });
    const result = await client.callTool({ name: "check_draft", arguments: { text: DRAFT } });
    expect(text(result)).toContain("This report covers version 3f9a1c2b7d10 of the text, and only that version. After any change to the draft, check it again.");
    expect((result.structuredContent as { version?: string }).version).toBe("3f9a1c2b7d10");
  });

  it("logs each tool call by name and whether it answered, never what was sent", async () => {
    const { client, deps } = await connect();
    await client.callTool({ name: "check_draft", arguments: { text: DRAFT } });
    await client.callTool({ name: "get_check", arguments: { id: "wrun_1" } });
    expect(deps.log).toHaveBeenNthCalledWith(1, LINK, "check_draft", true);
    expect(deps.log).toHaveBeenNthCalledWith(2, LINK, "get_check", true);
    expect(JSON.stringify(vi.mocked(deps.log!).mock.calls.map((c) => c.slice(1)))).not.toContain("PRIVILEGED");

    // A refusal (a cap, a check that could not start) is a call that did not answer.
    const refused = await connect({ check: vi.fn(async (): Promise<ConnectorAnswer> => ({ kind: "message", text: "This link has reached today's checks." })) });
    await refused.client.callTool({ name: "check_draft", arguments: { text: DRAFT } });
    expect(refused.deps.log).toHaveBeenCalledWith(LINK, "check_draft", false);

    const failing = await connect({ check: vi.fn(async () => Promise.reject(new Error("boom"))) });
    await failing.client.callTool({ name: "check_draft", arguments: { text: DRAFT } });
    expect(failing.deps.log).toHaveBeenCalledWith(LINK, "check_draft", false);
    // A log that can't be written never fails the call.
    const deaf = await connect({ log: vi.fn(async () => Promise.reject(new Error("db down"))) });
    expect((await deaf.client.callTool({ name: "check_draft", arguments: { text: DRAFT } })).isError).toBeFalsy();
  });

  it("check_document answers the citations and, after them, the facts compared with the matter", async () => {
    const facts = { matter: "Pier 4 lease", sample: false, result: { status: "checked" as const, conflicts: [{ draftQuote: "five years", sourceId: "S1", sourceLabel: "Fact sheet: Term", sourceQuote: "three years", reason: "The term differs." }], dropped: 0, sourcesRead: 4, partial: false } };
    const document = vi.fn(async (): Promise<DocumentAnswer> => ({ kind: "document", check: { kind: "findings", runId: "wrun_1", findings: FINDINGS, version: "3f9a1c2b7d10" }, facts }));
    const { client, deps } = await connect({ document });
    expect((await client.listTools()).tools.map((t) => t.name)).toEqual(["check_draft", "get_check", "check_document"]);
    const result = await client.callTool({ name: "check_document", arguments: { text: DRAFT, matter: "Pier 4" } });
    expect(document).toHaveBeenCalledWith(LINK, DRAFT, "Pier 4");
    const said = text(result);
    expect(said.indexOf("Spector cite check")).toBeLessThan(said.indexOf("Facts against the matter: Pier 4 lease"));
    expect(said).toContain('The matter says (Fact sheet: Term): "three years"');
    expect(result.structuredContent).toMatchObject({ id: "wrun_1", version: "3f9a1c2b7d10", facts: { matter: "Pier 4 lease", status: "checked", sourcesRead: 4 } });
    expect(deps.log).toHaveBeenCalledWith(LINK, "check_document", true);

    const plain = await connect({ document: vi.fn(async (): Promise<DocumentAnswer> => ({ kind: "document", check: { kind: "findings", runId: "wrun_1", findings: FINDINGS } })) });
    expect(text(await plain.client.callTool({ name: "check_document", arguments: { text: DRAFT } }))).not.toContain("Facts against the matter");
  });

  it("offers get_matter_context only where a matter can be opened, and marks it read-only", async () => {
    const { client } = await connect({ matter: vi.fn(async (): Promise<MatterAnswer> => ({ kind: "message", text: "x" })) });
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual(["check_draft", "get_check", "get_matter_context"]);
    expect(tools[2]!.annotations?.readOnlyHint).toBe(true);
    expect(tools[2]!.inputSchema.required ?? []).toEqual([]);
  });

  it("get_matter_context hands on the matter and the question, and answers as data and as words", async () => {
    const choose: MatterAnswer = { kind: "choose", why: "none_named", asked: null, matters: [{ id: "m1", name: "Pier 4 lease", number: "2026-0021", clientName: "Bellhaven", status: "open" }] };
    const matter = vi.fn(async (): Promise<MatterAnswer> => choose);
    const { client, deps } = await connect({ matter });
    const result = await client.callTool({ name: "get_matter_context", arguments: { matter: "Pier 4", question: "When does it end?" } });
    expect(matter).toHaveBeenCalledWith(LINK, "Pier 4", "When does it end?");
    expect(text(result)).toContain("- Pier 4 lease (2026-0021), Bellhaven");
    expect(result.structuredContent).toEqual({ choose: "none_named", matters: choose.matters });
    expect(deps.log).toHaveBeenCalledWith(LINK, "get_matter_context", true);
    expect(JSON.stringify(vi.mocked(deps.log!).mock.calls.map((c) => c.slice(1)))).not.toContain("Pier 4");
  });

  it("get_matter_context on an ended link answers the ended sentence, and a failure its own plain sentence", async () => {
    const matter = vi.fn(async (): Promise<MatterAnswer> => Promise.reject(new Error("Bellhaven secret")));
    const ended = await connect({ matter, link: async (): Promise<LinkState> => ({ ok: false, why: "ended", kind: "demo" }) });
    expect(text(await ended.client.callTool({ name: "get_matter_context", arguments: {} }))).toBe(demoEndedCopy("https://spector.example/connect"));
    expect(matter).not.toHaveBeenCalled();
    const failing = await connect({ matter });
    const result = await failing.client.callTool({ name: "get_matter_context", arguments: { matter: "x" } });
    expect(result.isError).toBe(true);
    expect(text(result)).toBe("Spector couldn't read this matter right now. Please try again.");
  });

  it("a failure answers one plain sentence, never the error's text or the draft", async () => {
    const { client } = await connect({ check: async () => Promise.reject(new Error(`db exploded on ${DRAFT}`)) });
    const result = await client.callTool({ name: "check_draft", arguments: { text: DRAFT } });
    expect(result.isError).toBe(true);
    expect(text(result)).toBe("Spector couldn't run this check right now. Please try again.");
  });
  it("draft_document and get_draft are offered together, read-only, and answer the draft or how to collect it", async () => {
    const done = { kind: "draft" as const, id: "wrun_d1", state: "done" as const, matter: "Pier 4 lease", sample: false, version: "3f9a1c2b7d10", draft: { status: "drafted" as const, title: "Demand letter", text: "Dear Counsel:", paragraphs: [{ text: "Dear Counsel:", sources: [] }], gaps: [], blanks: 0, sourcesRead: 3, partial: false } };
    const draft = vi.fn(async () => ({ kind: "draft" as const, id: "wrun_d1", state: "running" as const }));
    const readDraft = vi.fn(async () => done);
    // One without the other offers neither.
    expect((await (await connect({ draft })).client.listTools()).tools.map((t) => t.name)).toEqual(["check_draft", "get_check"]);
    const { client, deps } = await connect({ draft, readDraft });
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual(["check_draft", "get_check", "draft_document", "get_draft"]);
    expect(tools[2]!.inputSchema.required).toEqual(["kind"]);
    expect(tools[2]!.annotations?.readOnlyHint).toBe(true);

    const started = await client.callTool({ name: "draft_document", arguments: { matter: "Pier 4", kind: "Demand letter", instructions: "To the landlord." } });
    expect(draft).toHaveBeenCalledWith(LINK, { matter: "Pier 4", kind: "Demand letter", instructions: "To the landlord." });
    expect(text(started)).toContain('get_draft with id "wrun_d1"');
    expect(started.structuredContent).toEqual({ id: "wrun_d1", state: "running" });

    const got = await client.callTool({ name: "get_draft", arguments: { id: "wrun_d1" } });
    expect(readDraft).toHaveBeenCalledWith(LINK, "wrun_d1");
    expect(text(got)).toContain("Spector draft: Demand letter");
    expect(got.structuredContent).toMatchObject({ id: "wrun_d1", state: "done", version: "3f9a1c2b7d10", title: "Demand letter" });
    expect(deps.log).toHaveBeenCalledWith(LINK, "draft_document", true);
    expect(deps.log).toHaveBeenCalledWith(LINK, "get_draft", true);
  });
  it("export_word is offered with the draft tools, read-only, and answers the file's link or one plain sentence", async () => {
    const draft = vi.fn(async () => ({ kind: "draft" as const, id: "wrun_d1", state: "running" as const }));
    const readDraft = vi.fn(async () => ({ kind: "message" as const, text: "x" }));
    const word = vi.fn(async (_link: unknown, { id }: { id: string }) => (id === "wrun_c1" ? { kind: "checked-word" as const, id: "wrun_w1", url: "https://spector.test/api/connector/drafts/wrun_w1/word", title: "Opposition", version: "aaaaaaaaaaaa", changes: 2, unplaced: 1, flagged: 3 } : id === "wrun_d1" ? { kind: "word" as const, id, url: "https://spector.test/api/connector/drafts/wrun_d1/word", title: "Demand letter", version: "3f9a1c2b7d10" } : { kind: "message" as const, text: "This draft wasn't found." }));
    // Without the draft tools there is no draft to export.
    expect((await (await connect({ word })).client.listTools()).tools.map((t) => t.name)).toEqual(["check_draft", "get_check"]);
    const { client, deps } = await connect({ draft, readDraft, word });
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual(["check_draft", "get_check", "draft_document", "get_draft", "export_word"]);
    expect(tools[4]!.annotations?.readOnlyHint).toBe(true);
    const got = await client.callTool({ name: "export_word", arguments: { id: "wrun_d1" } });
    expect(word).toHaveBeenCalledWith(LINK, { id: "wrun_d1", text: undefined, title: undefined });
    expect(text(got)).toContain("https://spector.test/api/connector/drafts/wrun_d1/word");
    expect(text(got)).toContain("version 3f9a1c2b7d10");
    expect(got.structuredContent).toEqual({ id: "wrun_d1", url: "https://spector.test/api/connector/drafts/wrun_d1/word", title: "Demand letter", version: "3f9a1c2b7d10" });
    expect(text(await client.callTool({ name: "export_word", arguments: { id: "nope" } }))).toBe("This draft wasn't found.");
    const checked = await client.callTool({ name: "export_word", arguments: { id: "wrun_c1", text: "The brief.", title: "Opposition" } });
    expect(word).toHaveBeenCalledWith(LINK, { id: "wrun_c1", text: "The brief.", title: "Opposition" });
    expect(text(checked)).toContain("2 quotes corrected to the source's own words as tracked changes");
    expect(text(checked)).toContain("1 correction could not be placed");
    expect(text(checked)).toContain("3 citations that are not Verified are listed there too");
    expect(checked.structuredContent).toMatchObject({ id: "wrun_w1", changes: 2, unplaced: 1, flagged: 3 });
    expect(deps.log).toHaveBeenCalledWith(LINK, "export_word", true);
  });

  it("offers the review panel on check_document only when asked to, and leaves every answer as it was", async () => {
    const document = vi.fn(async (): Promise<DocumentAnswer> => ({ kind: "document", check: { kind: "findings", runId: "wrun_1", findings: FINDINGS } }));
    const plain = await connect({ document });
    expect(plain.client.getServerCapabilities()?.resources).toBeUndefined();
    expect((await plain.client.listTools()).tools.every((t) => t._meta === undefined)).toBe(true);

    const { client } = await connect({ document, panel: true });
    const { tools } = await client.listTools();
    expect(tools.find((t) => t.name === "check_document")!._meta).toEqual({
      ui: { resourceUri: "ui://spector/review-v1.html" },
      "ui/resourceUri": "ui://spector/review-v1.html",
      "openai/outputTemplate": "ui://spector/review-v1.html",
    });
    expect(tools.filter((t) => t._meta).map((t) => t.name)).toEqual(["check_document"]);
    expect((await client.listResources()).resources.map((r) => [r.uri, r.mimeType])).toEqual([["ui://spector/review-v1.html", "text/html;profile=mcp-app"]]);
    const { contents } = await client.readResource({ uri: "ui://spector/review-v1.html" });
    expect(contents[0]!.mimeType).toBe("text/html;profile=mcp-app");
    expect(String((contents[0] as { text?: string }).text)).toContain("Spector review panel");
    const args = { name: "check_document", arguments: { text: DRAFT } };
    expect(await client.callTool(args)).toEqual(await plain.client.callTool(args));
    // Without check_document there is nothing to show a panel for.
    expect((await connect({ panel: true })).client.getServerCapabilities()?.resources).toBeUndefined();
  });

});
