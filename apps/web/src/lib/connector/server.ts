import "server-only";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { ConnectorFinding, ConnectorFindings } from "@spector/core";
import type { ConnectorLink } from "@spector/db";
import type { LinkState } from "./links";
import type { ConnectorAnswer } from "./runs";
import { DEMO_DAYS } from "./settings";

/**
 * The Spector connector's tools, as an AI assistant sees them. Two tools: check a draft, and read a check that
 * was still running. Every call asks for the link's state first, so a link that ends between two calls stops at
 * once. A failure answers one fixed sentence: an error's own text could carry the draft.
 */
export interface ConnectorServerDeps {
  /** The state of the link this request came in on, asked on every tool call. */
  link(): Promise<LinkState>;
  check(link: ConnectorLink, text: string): Promise<ConnectorAnswer>;
  read(link: ConnectorLink, runId: string): Promise<ConnectorAnswer>;
  /** The setup page's address, where an ended link's owner signs in. */
  connectUrl: string;
}

export const CHECK_DRAFT_DESCRIPTION =
  "Check a legal draft with Spector before you present it. Send the full text of any draft that cites cases, statutes or the record. Returns each citation's status, the evidence, and exact fixes for misquotes. If the result says the check is still running, call get_check with its id.";
export const GET_CHECK_DESCRIPTION = "Get the findings for a Spector check that was still running.";
export const FAILED_COPY = "Spector couldn't run this check right now. Please try again.";
export const demoEndedCopy = (connectUrl: string) => `Your ${DEMO_DAYS}-day Spector demo has ended. Sign in at Spector to keep checking: ${connectUrl}`;

type ToolResult = { content: { type: "text"; text: string }[]; structuredContent?: Record<string, unknown>; isError?: boolean };
const say = (text: string): ToolResult => ({ content: [{ type: "text", text }] });

function findingLines(f: ConnectorFinding, n: number): string[] {
  const lines = [`${n}. ${f.citation}: ${f.status}${f.reason ? `. ${f.reason}` : ""}`];
  if (f.source) lines.push(`   Source found: ${f.source}`);
  if (f.fix) lines.push(`   Fix: Replace "${f.fix.replace}" with "${f.fix.replaceWith}"`);
  for (const c of f.checks) lines.push(`   - ${c.check}: ${c.result}. ${c.reason}${c.evidence ? ` Evidence: "${c.evidence}"` : ""}`);
  return lines;
}

/** The findings in words, for an assistant that reads text and not the structured result. */
export function findingsText(id: string, f: ConnectorFindings): string {
  const lines: string[] = ["Spector cite check", f.summary];
  if (f.state === "running") lines.push(`This check is still running. Call get_check with id "${id}" to get the rest. Nothing below is final.`);
  f.findings.forEach((finding, i) => lines.push("", ...findingLines(finding, i + 1)));
  lines.push("", f.notice, f.instruction);
  if (f.state !== "running") lines.push("Sign in at Spector to save a report of this check.");
  return lines.filter((l, i) => l !== "" || lines[i - 1] !== "").join("\n");
}

function resultOf(answer: ConnectorAnswer): ToolResult {
  if (answer.kind === "message") return say(answer.text);
  return {
    content: [{ type: "text", text: findingsText(answer.runId, answer.findings) }],
    structuredContent: { id: answer.runId, ...answer.findings },
  };
}

export function buildConnectorServer(deps: ConnectorServerDeps): McpServer {
  const server = new McpServer({ name: "spector", title: "Spector", version: "1.0.0" });

  const guarded = async (run: (link: ConnectorLink) => Promise<ConnectorAnswer>): Promise<ToolResult> => {
    try {
      const state = await deps.link();
      // An unknown link never gets this far (the route answers 404); if it does, it reads as ended.
      if (!state.ok) return say(demoEndedCopy(deps.connectUrl));
      return resultOf(await run(state.link));
    } catch {
      return { ...say(FAILED_COPY), isError: true };
    }
  };

  server.registerTool(
    "check_draft",
    {
      title: "Check a draft with Spector",
      description: CHECK_DRAFT_DESCRIPTION,
      inputSchema: { text: z.string().describe("The draft's full text, with its citations and quotes exactly as written.") },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    ({ text }) => guarded((link) => deps.check(link, text)),
  );

  server.registerTool(
    "get_check",
    {
      title: "Get a Spector check",
      description: GET_CHECK_DESCRIPTION,
      inputSchema: { id: z.string().describe("The id a running check answered with.") },
      annotations: { readOnlyHint: true },
    },
    ({ id }) => guarded((link) => deps.read(link, id)),
  );

  return server;
}
