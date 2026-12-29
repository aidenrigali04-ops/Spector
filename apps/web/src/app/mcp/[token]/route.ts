import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { panelFor } from "@/lib/connector/panel";
import { connection } from "next/server";
import { schedulePurge } from "@/lib/check-retention";
import { linkDepsFromEnv, peekLink, type LinkState } from "@/lib/connector/links";
import { checkDocument, factModelFromEnv } from "@/lib/connector/document-check";
import { draftDepsFromEnv, readDraft, startDraft } from "@/lib/connector/draft";
import { checkedWordDepsFromEnv, exportWord } from "@/lib/connector/checked-word";
import { matterContext } from "@/lib/connector/matter-context";
import { matterContextDepsFromEnv } from "@/lib/connector/matter-sources";
import { isFirmMember, withMembership } from "@/lib/connector/member-links";
import { readConnectorCheck, runsDepsFromEnv, startConnectorCheck } from "@/lib/connector/runs";
import { buildConnectorServer } from "@/lib/connector/server";
import { connectorOn, requestOrigin } from "@/lib/connector/settings";

/**
 * `check_draft` waits up to SPECTOR_CONNECTOR_WAIT_SECONDS (45 at most) for a check; `check_document` may also wait
 * for the facts comparison, which is given up on after FACTS_TIMEOUT_MS.
 */
export const maxDuration = 120;
const FACTS_TIMEOUT_MS = 75_000;

const NOT_FOUND = () => Response.json({ error: "Not found." }, { status: 404 });

/**
 * The Spector connector: the address a lawyer adds to their AI assistant. The last path segment is their link's
 * secret. Every request stands alone (no session): the link is looked up, a tools server is made for it, and the
 * request is answered as JSON. 404 while the connector is off or for a link that doesn't exist (the same answer,
 * so nothing tells them apart); an ended link still answers, so its tools can say that it has ended.
 */
export async function POST(request: Request, ctx: RouteContext<"/mcp/[token]">) {
  await connection();
  const env = process.env;
  if (!connectorOn(env)) return NOT_FOUND();

  const { token } = await ctx.params;
  const links = linkDepsFromEnv(env);
  let state: LinkState;
  try {
    state = await peekLink(links, token);
  } catch {
    return Response.json({ error: "Spector's connector couldn't be reached right now. Please try again." }, { status: 503 });
  }
  if (!state.ok && state.why === "unknown") return NOT_FOUND();

  const origin = requestOrigin(request, env);
  const runs = runsDepsFromEnv(env, origin);
  const matters = matterContextDepsFromEnv(env);
  const drafts = draftDepsFromEnv(env, runs, matters);
  const server = buildConnectorServer({
    // Asked once per tool call: that is a use of the link (the setup page's "first check came through"), where
    // an assistant merely connecting or listing the tools is not.
    link: async () => {
      // A member's link works only while they are a member of its firm, asked on every call.
      const now = await withMembership(
        state,
        (userId, firmId) => isFirmMember(env, userId, firmId),
        (linkId) => links.links.revoke(linkId),
      );
      if (now.ok) await links.links.touch(now.link.id).catch(() => undefined);
      return now;
    },
    check: (link, text) => startConnectorCheck(runs, link, text),
    read: (link, runId) => readConnectorCheck(runs, link, runId),
    matter: (link, matter, question) => matterContext(matters, link, matter, question),
    document: (link, text, matter) => checkDocument({ runs, matters, factModel: factModelFromEnv(env), factsTimeoutMs: FACTS_TIMEOUT_MS }, link, text, matter),
    draft: (link, asked) => startDraft(drafts, link, asked),
    readDraft: (link, id) => readDraft(drafts, link, id),
    word: (link, asked) => exportWord({ ...checkedWordDepsFromEnv(runs), drafts }, link, asked, origin),
    panel: panelFor(env, new URL(request.url)),
    connectUrl: `${origin}/connect`,
    settingsUrl: `${origin}/settings/assistants`,
    log: (link, tool, ok) => links.links.logCall(link.id, tool, ok),
  });
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  // Connector checks past the retention window go after this answer is sent, at most once an hour.
  schedulePurge(env);
  return transport.handleRequest(request);
}

const POST_ONLY = () => new Response(null, { status: 405, headers: { allow: "POST" } });

/** No server-to-client stream and no session to end: only POST is served. */
export const GET = POST_ONLY;
export const DELETE = POST_ONLY;
