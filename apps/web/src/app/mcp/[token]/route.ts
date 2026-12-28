import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { connection } from "next/server";
import { schedulePurge } from "@/lib/check-retention";
import { linkDepsFromEnv, resolveLink, type LinkState } from "@/lib/connector/links";
import { readConnectorCheck, runsDepsFromEnv, startConnectorCheck } from "@/lib/connector/runs";
import { buildConnectorServer } from "@/lib/connector/server";
import { connectorOn } from "@/lib/connector/settings";
import { siteUrl } from "@/lib/env";

/** `check_draft` waits up to SPECTOR_CONNECTOR_WAIT_SECONDS (55 at most) for a check. */
export const maxDuration = 60;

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
  let state: LinkState;
  try {
    state = await resolveLink(linkDepsFromEnv(env), token);
  } catch {
    return Response.json({ error: "Spector's connector couldn't be reached right now. Please try again." }, { status: 503 });
  }
  if (!state.ok && state.why === "unknown") return NOT_FOUND();

  const runs = runsDepsFromEnv(env);
  const server = buildConnectorServer({
    link: async () => state,
    check: (link, text) => startConnectorCheck(runs, link, text),
    read: (link, runId) => readConnectorCheck(runs, link, runId),
    connectUrl: `${siteUrl(env) ?? new URL(request.url).origin}/connect`,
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
