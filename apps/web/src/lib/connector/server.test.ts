import { describe, expect, it, vi } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { connectorFindings, emptyRunView } from "@spector/core";
import type { ConnectorLink } from "@spector/db";
import type { LinkState } from "./links";
import type { ConnectorAnswer } from "./runs";
import { buildConnectorServer, demoEndedCopy, type ConnectorServerDeps } from "./server";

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

  it("a failure answers one plain sentence, never the error's text or the draft", async () => {
    const { client } = await connect({ check: async () => Promise.reject(new Error(`db exploded on ${DRAFT}`)) });
    const result = await client.callTool({ name: "check_draft", arguments: { text: DRAFT } });
    expect(result.isError).toBe(true);
    expect(text(result)).toBe("Spector couldn't run this check right now. Please try again.");
  });
});
