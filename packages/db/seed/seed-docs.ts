/**
 * Writes docs.ts's documents, and what each person has of them (stars, when they opened them), into
 * Hale & Ortiz. Like the rest of the seed it adds what is missing and changes nothing already there: a
 * document whose title the firm already has is skipped, so running it twice adds nothing. The five starter
 * templates are not written here; the documents migration inserts them.
 *
 * It runs as the server, where `auth.uid()` is null, so each document names its owner and author itself.
 */
import { bodyText } from "@spector/core/docs";
import type { Queryable, SpectorDb } from "../src/types";
import { generateDocs, type SeedDoc } from "./docs";
import { generateFirm, SEED_NOW, type MemberKey } from "./generate";

/** The seed's generator seed, as in seed.ts. */
const GENERATOR_SEED = 20261206;

export interface SeedDocsResult {
  /** Documents added. */
  documents: number;
  /** Per-person rows (stars and opens) added with them. */
  states: number;
  /** Documents left out because their matter isn't in the firm: one line each. */
  skipped: string[];
}

/** The documents Hale & Ortiz gets: the same every time for the seed's moment. */
export function haleOrtizDocs(): SeedDoc[] {
  return generateDocs(generateFirm(GENERATOR_SEED, SEED_NOW), SEED_NOW);
}

async function addDocs(
  q: Queryable,
  firmId: string,
  people: Record<MemberKey, string>,
  docs: SeedDoc[],
): Promise<SeedDocsResult> {
  const have = new Set(
    (
      await q.query<{ title: string }>(
        "select title from public.documents where workspace_id = $1",
        [firmId],
      )
    ).rows.map((r) => r.title),
  );
  const matters = new Map(
    (
      await q.query<{ number: string; id: string; client_id: string }>(
        "select number, id, client_id from public.matters where workspace_id = $1",
        [firmId],
      )
    ).rows.map((m) => [m.number, m]),
  );
  const out: SeedDocsResult = { documents: 0, states: 0, skipped: [] };
  for (const d of docs) {
    if (have.has(d.title)) continue;
    const matter = matters.get(d.matter);
    if (!matter) {
      out.skipped.push(`"${d.title}": matter ${d.matter} is not in the firm`);
      continue;
    }
    const made = await q.query<{ id: string }>(
      `insert into public.documents
         (workspace_id, client_id, matter_id, title, content, body_text, owner_id, created_by,
          created_at, updated_at, updated_by, deleted_at, deleted_by)
       values ($1, $2, $3, $4, $5::jsonb, $6, $7, $7, $8, $9, $10, $11, $12)
       returning id`,
      [
        firmId,
        matter.client_id,
        matter.id,
        d.title,
        JSON.stringify(d.content),
        bodyText(d.content),
        people[d.owner],
        d.createdAt,
        d.updatedAt,
        people[d.updatedBy],
        d.removedAt,
        d.removedBy ? people[d.removedBy] : null,
      ],
    );
    const id = made.rows[0]!.id;
    out.documents += 1;
    for (const s of d.state) {
      await q.query(
        `insert into public.document_user_state (document_id, workspace_id, user_id, starred, last_opened_at)
         values ($1, $2, $3, $4, $5)`,
        [id, firmId, people[s.member], s.starred, s.lastOpenedAt],
      );
      out.states += 1;
    }
  }
  return out;
}

/**
 * Seeds the firm's documents, as the server, in one transaction. `people` is `seedFirms`'s own
 * (`SeedResult.people`); the documents' matters are read by number.
 */
export async function seedDocs(
  db: SpectorDb,
  firmId: string,
  people: Record<MemberKey, string>,
  docs: SeedDoc[] = haleOrtizDocs(),
): Promise<SeedDocsResult> {
  return db.asServer((q) => addDocs(q, firmId, people, docs));
}
