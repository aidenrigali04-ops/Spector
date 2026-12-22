import "server-only";
import { randomUUID } from "node:crypto";
import { bodyText, titleFromFileName } from "@spector/core/docs";
import { z } from "zod";
import type { Member } from "@/lib/member";
import { call, tryAsMember } from "@/server/sql";
import { readDocx, WordReadError, type LeftOut } from "./word/read-docx";

/*
 * Open > Upload (Slice 7): a Word file becomes a new document, filed where the person chose, as the signed-in
 * person. One transaction makes it (named after the file), saves the text read from the file as its first revision,
 * and sets its paper and margins, so a document is never left half made. The database decides who may file where,
 * behind the matter walls, as it does for File > New.
 */

export type ImportResult =
  | { id: string; left: LeftOut[] }
  | { error: "invalid" | "unreadable" | "too_large" | "failed" };

const Filing = z.object({ clientId: z.uuid(), matterId: z.uuid().nullable() });

export async function importWordDocument(
  member: Pick<Member, "userId" | "firmId">,
  file: { name: string; bytes: Uint8Array },
  filing: unknown,
): Promise<ImportResult> {
  const where = Filing.safeParse(filing);
  if (!where.success) return { error: "invalid" };
  let read;
  try {
    read = readDocx(file.bytes);
  } catch (err) {
    if (err instanceof WordReadError) return { error: err.reason };
    // The parts of a file that isn't Word's (or is damaged) can fail anywhere in the reading.
    return { error: "unreadable" };
  }
  const { content, pageSetup, left } = read;
  const { data, error } = await tryAsMember(member.userId, async (q) => {
    const id = await call<string>(
      q,
      "public.document_create(ws => $1, client => $2, matter => $3, title => $4, template => null)",
      [member.firmId, where.data.clientId, where.data.matterId, titleFromFileName(file.name)],
    );
    await call<number>(
      q,
      "public.document_save(doc => $1, expected_revision => 0, content => $2::jsonb, body_text => $3, attempt => $4)",
      [id, JSON.stringify(content), bodyText(content), randomUUID()],
    );
    await call<unknown>(q, "public.document_page_setup(doc => $1, setup => $2::jsonb)", [id, JSON.stringify(pageSetup)]);
    return id;
  });
  if (error) {
    // A filing that doesn't fit: a client or matter that isn't there, or that this person can't read.
    if (["P0002", "23514", "23503", "23502", "22P02", "42501"].includes(error.code ?? "")) return { error: "invalid" };
    console.error("[spector] Could not make a document from a Word file", error);
    return { error: "failed" };
  }
  return { id: data, left };
}
