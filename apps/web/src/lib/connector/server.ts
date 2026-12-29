import "server-only";
import { PANEL_MIME, PANEL_TOOL_META, PANEL_URI, panelPage } from "./panel";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { ConnectorFinding, ConnectorFindings } from "@spector/core";
import type { ConnectorLink } from "@spector/db";
import { factsText, pickText, type DocumentAnswer } from "./document-check";
import { DRAFT_UNAVAILABLE_COPY, draftText, type DraftAnswer } from "./draft";
import { checkedWordText, WORD_UNAVAILABLE_COPY, type CheckedWordAnswer } from "./checked-word";
import { wordText } from "./draft-word";
import type { LinkState } from "./links";
import { MATTER_UNAVAILABLE_COPY, matterText, type MatterAnswer } from "./matter-context";
import type { ConnectorAnswer } from "./runs";
import { DEMO_DAYS } from "./settings";

/**
 * The Spector connector's tools, as an AI assistant sees them: check a draft, read a check that was still
 * running, and open a matter. Every call asks for the link's state first, so a link that ends between two calls stops at
 * once. A failure answers one fixed sentence: an error's own text could carry the draft.
 */
export interface ConnectorServerDeps {
  /** The state of the link this request came in on, asked on every tool call. */
  link(): Promise<LinkState>;
  check(link: ConnectorLink, text: string): Promise<ConnectorAnswer>;
  read(link: ConnectorLink, runId: string): Promise<ConnectorAnswer>;
  /** `check_draft`, with the draft's facts compared against a matter when one is named; left out, not offered. */
  document?(link: ConnectorLink, text: string, matter: string | undefined): Promise<DocumentAnswer>;
  /** Opens a matter by name or number; left out, the tool is not offered. */
  matter?(link: ConnectorLink, matter: string | undefined, question: string | undefined): Promise<MatterAnswer>;
  /** Starts a first draft of a document from a matter's file; left out, `draft_document` and `get_draft` are not offered. */
  draft?(link: ConnectorLink, asked: { matter: string | undefined; kind: string; instructions: string | undefined }): Promise<DraftAnswer>;
  /** A draft that was still being written. */
  readDraft?(link: ConnectorLink, id: string): Promise<DraftAnswer>;
  /** The link to a Word file: a finished draft's, or with `text` a finished check's document with its corrections tracked. Left out, `export_word` is not offered. */
  word?(link: ConnectorLink, asked: { id: string; text: string | undefined; title: string | undefined }): Promise<CheckedWordAnswer>;
  /** Offer the review panel on `check_document`: a page the assistant's app shows inside the conversation. */
  panel?: boolean;
  /** The setup page's address, where an ended link's owner signs in. */
  connectUrl: string;
  /** Where a member makes a new link. */
  settingsUrl: string;
  /** Records which tool was called and whether it answered (`connector_calls`). Never what was sent. */
  log?(link: ConnectorLink, tool: string, ok: boolean): Promise<void>;
}

export const CHECK_DRAFT_DESCRIPTION =
  "Check a legal draft with Spector before you present it. Send the full text of any draft that cites cases, statutes or the record. Returns each citation's status, the evidence, and exact fixes for misquotes. If the result says the check is still running, call get_check with its id.";
export const GET_CHECK_DESCRIPTION = "Get the findings for a Spector check that was still running.";
export const CHECK_DOCUMENT_DESCRIPTION =
  "Check a legal draft or an opposing filing with Spector. Send its full text. Returns each citation's status, the evidence and exact fixes for misquotes, and names the version of the text the report covers. Give the matter's name or number to also compare the draft's statements of fact with that matter's own facts, agreements, dates, notes and record. If the result says the check is still running, call get_check with its id.";
export const GET_MATTER_CONTEXT_DESCRIPTION =
  "Open a matter in Spector before you draft or answer about it. Give the matter's name or number; leave it out to see which matters there are. Returns the matter's parties, approved facts, documents, agreements, dates ahead and notes, each with where it came from. Add a question to get the passages of the record that bear on it. Nothing is changed.";
export const DRAFT_DOCUMENT_DESCRIPTION =
  "Have Spector write a first draft of a document from a matter's own file. Give the matter's name or number, the kind of document (a demand letter, a status update to the client, a chronology) and what it should do. Spector writes only from the matter's facts, agreements, dates, notes and record, marks what the file does not give as a blank, and adds no case law of its own. If the result says the draft is still being written, call get_draft with its id. Run the final text through check_document before it is used.";
export const GET_DRAFT_DESCRIPTION = "Collect a Spector draft that was still being written.";
export const EXPORT_WORD_DESCRIPTION =
  "Get a Word file from Spector. Returns a download link to give the lawyer: it opens in the browser where they are signed in to Spector, or where they made their free link. Two uses. (1) A Spector draft: give the id of a finished draft from draft_document or get_draft; the file is the draft as Spector wrote it, with its blanks highlighted. (2) A checked document: give the id of a finished check from check_document or get_check, together with the exact full text that check covered; the file is that text with Spector's quote corrections as tracked changes the lawyer accepts or rejects in Word, and the citations that are not Verified listed on a last page. If the text has changed since the check, check it again first.";
export const FAILED_COPY = "Spector couldn't run this check right now. Please try again.";
export const memberEndedCopy = (settingsUrl: string) => `This Spector link was turned off. Make a new one in Spector, under Settings, then Assistants: ${settingsUrl}`;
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
export const versionLine = (version: string) => `This report covers version ${version} of the text, and only that version. After any change to the draft, check it again.`;

export function findingsText(id: string, f: ConnectorFindings, reportUrl?: string, version?: string): string {
  const lines: string[] = ["Spector cite check", f.summary];
  if (f.state === "running") lines.push(`This check is still running. Call get_check with id "${id}" to get the rest. Nothing below is final.`);
  f.findings.forEach((finding, i) => lines.push("", ...findingLines(finding, i + 1)));
  lines.push("", f.notice, f.instruction);
  if (version) lines.push(versionLine(version));
  if (f.state !== "running") lines.push(reportUrl ? `The full report is saved in Spector: ${reportUrl}` : "Sign in at Spector to save a report of this check.");
  return lines.filter((l, i) => l !== "" || lines[i - 1] !== "").join("\n");
}

function matterResult(answer: MatterAnswer): ToolResult {
  const text = matterText(answer);
  if (answer.kind === "message") return say(text);
  return { content: [{ type: "text", text }], structuredContent: answer.kind === "context" ? { ...answer.context } : { choose: answer.why, matters: answer.matters } };
}

function documentResult(answer: DocumentAnswer): ToolResult {
  if (answer.kind === "message") return say(answer.text);
  if (answer.kind === "choose") return { content: [{ type: "text", text: pickText(answer.pick) }], structuredContent: { choose: answer.pick.why, matters: answer.pick.matters } };
  const base = resultOf(answer.check);
  if (!answer.facts) return base;
  return {
    content: [{ type: "text", text: `${base.content[0]!.text}\n\n${factsText(answer.facts)}` }],
    structuredContent: { ...base.structuredContent, facts: { matter: answer.facts.matter, sample: answer.facts.sample, ...answer.facts.result } },
  };
}

function wordResult(answer: CheckedWordAnswer): ToolResult {
  if (answer.kind === "message") return say(answer.text);
  if (answer.kind === "checked-word") return { content: [{ type: "text", text: checkedWordText(answer) }], structuredContent: { id: answer.id, url: answer.url, title: answer.title, version: answer.version, changes: answer.changes, unplaced: answer.unplaced, flagged: answer.flagged } };
  return { content: [{ type: "text", text: wordText(answer) }], structuredContent: { id: answer.id, url: answer.url, title: answer.title, version: answer.version } };
}

function draftResult(answer: DraftAnswer): ToolResult {
  if (answer.kind === "message") return say(answer.text);
  if (answer.kind === "choose") return { content: [{ type: "text", text: pickText(answer.pick) }], structuredContent: { choose: answer.pick.why, matters: answer.pick.matters } };
  const text = draftText(answer);
  if (answer.state === "running") return { content: [{ type: "text", text }], structuredContent: { id: answer.id, state: "running" } };
  return { content: [{ type: "text", text }], structuredContent: { id: answer.id, state: "done", matter: answer.matter, sample: answer.sample, version: answer.version, ...answer.draft } };
}

function resultOf(answer: ConnectorAnswer): ToolResult {
  if (answer.kind === "message") return say(answer.text);
  return {
    content: [{ type: "text", text: findingsText(answer.runId, answer.findings, answer.reportUrl, answer.version) }],
    structuredContent: { id: answer.runId, ...answer.findings, ...(answer.version ? { version: answer.version } : {}), ...(answer.reportUrl ? { reportUrl: answer.reportUrl } : {}) },
  };
}

export function buildConnectorServer(deps: ConnectorServerDeps): McpServer {
  const server = new McpServer({ name: "spector", title: "Spector", version: "1.0.0" });

  const guarded = async <A extends { kind: string }>(
    tool: string,
    run: (link: ConnectorLink) => Promise<A>,
    result: (answer: A) => ToolResult,
    failed = FAILED_COPY,
  ): Promise<ToolResult> => {
    let link: ConnectorLink | null = null;
    // A log that can't be written never fails the call.
    const log = async (ok: boolean) => void (link && (await deps.log?.(link, tool, ok).catch(() => undefined)));
    try {
      const state = await deps.link();
      // An unknown link never gets this far (the route answers 404); if it does, it reads as ended.
      if (!state.ok) return say(state.kind === "member" ? memberEndedCopy(deps.settingsUrl) : demoEndedCopy(deps.connectUrl));
      link = state.link;
      const answer = await run(state.link);
      // A refusal (a cap, a check that could not start) is a call that did not answer.
      await log(answer.kind !== "message");
      return result(answer);
    } catch {
      await log(false);
      return { ...say(failed), isError: true };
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
    ({ text }) => guarded("check_draft", (link) => deps.check(link, text), resultOf),
  );

  server.registerTool(
    "get_check",
    {
      title: "Get a Spector check",
      description: GET_CHECK_DESCRIPTION,
      inputSchema: { id: z.string().describe("The id a running check answered with.") },
      annotations: { readOnlyHint: true },
    },
    ({ id }) => guarded("get_check", (link) => deps.read(link, id), resultOf),
  );

  const checkDocument = deps.document;
  if (checkDocument && deps.panel) {
    server.registerResource(
      "review-panel",
      PANEL_URI,
      { title: "Spector review", description: "Spector's findings for a checked document.", mimeType: PANEL_MIME },
      async () => ({ contents: [{ uri: PANEL_URI, mimeType: PANEL_MIME, text: panelPage(), _meta: { ui: { prefersBorder: true } } }] }),
    );
  }
  if (checkDocument) {
    server.registerTool(
      "check_document",
      {
        title: "Check a document with Spector",
        description: CHECK_DOCUMENT_DESCRIPTION,
        inputSchema: {
          text: z.string().describe("The document's full text, with its citations and quotes exactly as written."),
          matter: z.string().max(200).optional().describe("The matter's name or number, to compare the document's facts with that matter."),
        },
        annotations: { readOnlyHint: true, openWorldHint: true },
        ...(deps.panel ? { _meta: PANEL_TOOL_META } : {}),
      },
      ({ text, matter }) => guarded("check_document", (link) => checkDocument(link, text, matter), documentResult),
    );
  }

  const openMatter = deps.matter;
  if (openMatter) {
    server.registerTool(
      "get_matter_context",
      {
        title: "Open a matter in Spector",
        description: GET_MATTER_CONTEXT_DESCRIPTION,
        inputSchema: {
          matter: z.string().max(200).optional().describe("The matter's name or number, as the lawyer said it."),
          question: z.string().max(500).optional().describe("What the task needs from the matter, in a sentence."),
        },
        annotations: { readOnlyHint: true },
      },
      ({ matter, question }) => guarded("get_matter_context", (link) => openMatter(link, matter, question), matterResult, MATTER_UNAVAILABLE_COPY),
    );
  }

  const draft = deps.draft;
  const readDraft = deps.readDraft;
  if (draft && readDraft) {
    server.registerTool(
      "draft_document",
      {
        title: "Draft a document with Spector",
        description: DRAFT_DOCUMENT_DESCRIPTION,
        inputSchema: {
          matter: z.string().max(200).optional().describe("The matter's name or number, as the lawyer said it."),
          kind: z.string().max(120).describe("The kind of document, for example a demand letter."),
          instructions: z.string().max(4000).optional().describe("What the document should do: who it is to, what it must cover, the tone."),
        },
        // It writes nothing to the firm's records: the draft comes back to the assistant and is saved nowhere else.
        annotations: { readOnlyHint: true },
      },
      ({ matter, kind, instructions }) => guarded("draft_document", (link) => draft(link, { matter, kind, instructions }), draftResult, DRAFT_UNAVAILABLE_COPY),
    );
    server.registerTool(
      "get_draft",
      {
        title: "Get a Spector draft",
        description: GET_DRAFT_DESCRIPTION,
        inputSchema: { id: z.string().describe("The id a draft still being written answered with.") },
        annotations: { readOnlyHint: true },
      },
      ({ id }) => guarded("get_draft", (link) => readDraft(link, id), draftResult, DRAFT_UNAVAILABLE_COPY),
    );
    const word = deps.word;
    if (word) {
      server.registerTool(
        "export_word",
        {
          title: "Get a Spector draft as a Word file",
          description: EXPORT_WORD_DESCRIPTION,
          inputSchema: {
            id: z.string().describe("The id of a finished Spector draft, or of a finished check."),
            text: z.string().optional().describe("For a check's id only: the full text that check covered, exactly as it was sent."),
            title: z.string().optional().describe("For a check's id only: the document's title, used as the file's name."),
          },
          annotations: { readOnlyHint: true },
        },
        ({ id, text, title }) => guarded("export_word", (link) => word(link, { id, text, title }), wordResult, WORD_UNAVAILABLE_COPY),
      );
    }
  }

  return server;
}
