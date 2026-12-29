import "server-only";
import type { Queryable } from "@spector/db";
import { drawnLogo, type Letterhead } from "@/lib/billing-letterhead";
import { row } from "@/server/sql";

/* The brand a firm has published, as billing shows it (M5, slice 7). Never the draft of it. */

/** `ws` is SQL for the firm's id. Null while the firm has published no brand. */
export const letterheadSql = (ws: string) => `
  (select jsonb_build_object('color', k.color, 'font', k.font, 'senderName', k.sender_name, 'replyTo', nullif(k.reply_to, ''), 'contact', nullif(btrim(k.footer_contact), ''),
          'logo', case when a.id is not null then jsonb_build_object('id', a.id, 'type', a.content_type, 'width', a.width, 'height', a.height) end)
     from public.brand_kits k left join public.brand_assets a on a.id = k.logo_light and a.workspace_id = k.workspace_id
    where k.workspace_id = ${ws} and k.stage = 'published')`;

export async function letterheadOn(q: Queryable, firmId: string): Promise<Letterhead | null> {
  return (await row<{ l: Letterhead | null }>(q, `select ${letterheadSql("$1")} as l`, [firmId]))?.l ?? null;
}

/** The logo a PDF or an email of the firm's takes, or null: it has none, or one that can't be drawn there. */
export async function drawnLogoBytes(q: Queryable, letterhead: Letterhead | null | undefined): Promise<Buffer | null> {
  const logo = drawnLogo(letterhead ?? null);
  return logo ? logoBytes(q, logo.id) : null;
}

/** A logo's bytes, or null once it is gone. */
export async function logoBytes(q: Queryable, id: string): Promise<Buffer | null> {
  const found = await row<{ data: string }>(q, "select encode(bytes, 'base64') as data from public.brand_assets where id = $1", [id]);
  return found ? Buffer.from(found.data, "base64") : null;
}

/** The letterhead of the firm whose payment link this is. The link's page has nobody signed in. */
export async function payPageLetterhead(q: Queryable, tokenHash: Buffer): Promise<Letterhead | null> {
  const found = await row<{ l: Letterhead | null }>(
    q,
    `select ${letterheadSql("p.ws")} as l
       from (select l.workspace_id as ws from public.invoice_pay_links l where l.token_hash = $1
             union all select l.workspace_id from public.retainer_pay_links l where l.token_hash = $1 limit 1) p`,
    [tokenHash],
  );
  return found?.l ?? null;
}
