import "server-only";
import { claimWorkflowJob, emitWorkflowEvent, failWorkflowJob, SEED, setWorkflowConsumer } from "@spector/db";
import { z } from "zod";
import { localDbFromEnv } from "@/lib/local-db";
import { e2eRequestAllowed } from "@/server/docs/e2e-data";

/*
 * Test data for the recovery list's browser test (apps/web/e2e/local-workflow-recovery.spec.ts), and nothing
 * else. No product has a background consumer yet, so the test asks the server to stop one job of a stub consumer
 * on a seeded matter. It has Docs' gate (`e2eRequestAllowed`): local mode, a server Playwright started, this
 * computer. Anywhere else the route is a plain 404.
 */
const op = z.object({ op: z.literal("stoppedJob"), matter: z.enum(["contractDispute", "ridgewayAcquisition"]) });
const STUB = { name: "e2e.follow-up", version: 1, label: "Follow-up after a signed agreement", topics: ["stub.ping"], maxAttempts: 1 };

export async function handleWorkflowE2eRequest(request: Request): Promise<Response> {
  if (!e2eRequestAllowed(process.env, request.headers)) return new Response(null, { status: 404 });
  const parsed = op.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "bad_request" }, { status: 400 });
  // The local database only: this route can never reach a hosted one, even if its gate changed.
  const db = await localDbFromEnv(process.env);
  if (!db) return new Response(null, { status: 404 });
  try {
    const walled = parsed.data.matter === "ridgewayAcquisition";
    await setWorkflowConsumer(db, STUB);
    await emitWorkflowEvent(db, {
      firmId: SEED.firmId,
      topic: "stub.ping",
      subjectKind: "stub",
      subjectId: crypto.randomUUID(),
      clientId: walled ? SEED.clients.ridgeway : SEED.clients.bellhaven,
      matterId: SEED.matters[parsed.data.matter],
      state: "on",
      revision: "1",
      actorId: SEED.people.dana,
      cause: "browser_test",
    });
    let id: string | null = null;
    for (let job = await claimWorkflowJob(db, STUB.name, STUB.version, "e2e"); job; job = await claimWorkflowJob(db, STUB.name, STUB.version, "e2e")) {
      await failWorkflowJob(db, job.id, "e2e", "upstream_timeout");
      id = job.id;
    }
    return Response.json({ result: { id } }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    console.error("[spector] A workflow test-data request failed", err);
    return Response.json({ error: err instanceof Error ? err.message : "failed" }, { status: 500 });
  }
}
