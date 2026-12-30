import "server-only";
import { SEED } from "@spector/db";
import { localDbFromEnv } from "@/lib/local-db";
import { e2eRequestAllowed } from "@/server/docs/e2e-data";
import { isId } from "./write";

/*
 * Test data for Messages' browser tests, behind Docs' gate: a 404 anywhere but the local test server's database.
 * `long-channel` plants #docket-history, an open channel of 10,000 messages over three years, once, for the speed
 * test. It isn't in the seed, which every test database runs. `reminder-due` brings a message's reminders forward to
 * now, so no test waits for one. `lee-joins` and `lee-leaves` put Lee Park, whom no other test knows, in the firm and
 * take them out of it.
 */

export const LONG_CHANNEL = "5eed3000-0000-4000-8000-00000000c0ff";
const LEE = "5eed0000-0000-4000-8000-0000000f03e1";
const OPS = new Set(["long-channel", "reminder-due", "lee-joins", "lee-leaves"]);

export async function handleMessagesE2e(request: Request): Promise<Response> {
  if (!e2eRequestAllowed(process.env, request.headers)) return new Response(null, { status: 404 });
  const body = (await request.json().catch(() => null)) as { op?: string; message?: string } | null;
  if (!body?.op || !OPS.has(body.op) || (body.op === "reminder-due" && !isId(body.message))) return Response.json({ error: "bad_request" }, { status: 400 });
  const db = await localDbFromEnv(process.env);
  if (!db) return new Response(null, { status: 404 });
  if (body.op === "reminder-due") {
    await db.asServer((q) => q.query("update public.saved_messages set remind_at = now() where message_id = $1 and remind_at is not null", [body.message]));
    return Response.json({ result: null });
  }
  if (body.op === "lee-leaves" || body.op === "lee-joins") {
    await db.asServer(async (q) => {
      await q.query("delete from public.workspace_members where workspace_id = $1 and user_id = $2", [SEED.firmId, LEE]);
      if (body.op === "lee-leaves") return;
      await q.query("insert into auth.users (id, email) values ($1, 'lee.park@marrowlisle.example') on conflict (id) do nothing", [LEE]);
      await q.query("insert into public.profiles (id, display_name) values ($1, 'Lee Park') on conflict (id) do update set display_name = excluded.display_name", [LEE]);
      await q.query("insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, 'paralegal')", [SEED.firmId, LEE]);
    });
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
