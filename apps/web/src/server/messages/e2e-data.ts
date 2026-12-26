import "server-only";
import { SEED } from "@spector/db";
import { localDbFromEnv } from "@/lib/local-db";
import { e2eRequestAllowed } from "@/server/docs/e2e-data";
import { isId } from "./write";

/*
 * Test data for Messages' browser tests, behind Docs' gate: a 404 anywhere but the local test server's database.
 * `long-channel` plants #docket-history, an open channel of 10,000 messages over three years, once, for the speed
 * test. It isn't in the seed, which every test database runs. `reminder-due` brings a message's reminders forward to
 * now, so no test waits for one.
 */

export const LONG_CHANNEL = "5eed3000-0000-4000-8000-00000000c0ff";

export async function handleMessagesE2e(request: Request): Promise<Response> {
  if (!e2eRequestAllowed(process.env, request.headers)) return new Response(null, { status: 404 });
  const body = (await request.json().catch(() => null)) as { op?: string; message?: string } | null;
  if (body?.op !== "long-channel" && !(body?.op === "reminder-due" && isId(body.message))) return Response.json({ error: "bad_request" }, { status: 400 });
  const db = await localDbFromEnv(process.env);
  if (!db) return new Response(null, { status: 404 });
  if (body.op === "reminder-due") {
    await db.asServer((q) => q.query("update public.saved_messages set remind_at = now() where message_id = $1 and remind_at is not null", [body.message]));
    return Response.json({ result: null });
  }
  await db.asServer(async (q) => {
    const exists = await q.query("select 1 from public.channels where id = $1", [LONG_CHANNEL]);
    if (exists.rows.length) return;
    const { dana, sam, priya } = SEED.people;
    await q.query(
      `insert into public.channels (id, workspace_id, kind, name, description, created_by, created_at)
       values ($1, $2, 'open', 'docket-history', 'Three years of docket notes.', $3, now() - interval '3 years')`,
      [LONG_CHANNEL, SEED.firmId, dana],
    );
    await q.query("select private.channel_add_members($1, $2)", [LONG_CHANNEL, [dana, sam, priya]]);
    // One statement: the last-message trigger runs once.
    await q.query(
      `insert into public.channel_messages (workspace_id, channel_id, author_id, kind, body, body_text, created_at)
       select $1, $2, (array[$3::uuid, $4::uuid, $5::uuid])[1 + i % 3], 'message',
              jsonb_build_object('type', 'doc', 'content', jsonb_build_array(jsonb_build_object('type', 'paragraph',
                'content', jsonb_build_array(jsonb_build_object('type', 'text', 'text', 'Docket note ' || i))))),
              'Docket note ' || i,
              now() - interval '3 years' + (i * interval '157 minutes')
       from generate_series(1, 10000) i`,
      [SEED.firmId, LONG_CHANNEL, dana, sam, priya],
    );
    await q.query(
      `update public.channel_members set last_read_message_id = (select id from public.channel_messages where channel_id = $1 order by created_at desc, id desc limit 1)
       where channel_id = $1`,
      [LONG_CHANNEL],
    );
    // Postgres refreshes its row estimates by itself after a load this size; the local database never does, and
    // without them it sorts the whole channel to find its newest page.
    await q.query("analyze public.channel_messages");
  });
  return Response.json({ result: { channel: LONG_CHANNEL } }, { headers: { "Cache-Control": "no-store" } });
}
