import "server-only";
import { VerifyRejectedError } from "@spector/brain";
import { UPLOAD_PAGES_CHECKED, uploadChecks, type CheckedPage, type RequestNoteKind, type RequestState, type RequestWants, type UploadCheck } from "@spector/core/portal";
import { errorSummary } from "@/lib/error-summary";
import { evidenceStore, type EvidenceStore } from "@/lib/evidence-storage";
import { recordsClientFromEnv } from "@/lib/records-deps";
import { isPortalAddress } from "../intake";
import { call } from "../sql";
import { asServer, UUID } from "./client";

/*
 * One thing a firm asked a client for (Phase 3, Slice 4), on the client's side. As everywhere in the portal, the
 * database checks the session and whose request it is, each time. A file goes straight from their browser to storage by a
 * link the server signs, is looked at here (no AI), and is seen by the firm only once they send it.
 */

export interface PortalFile {
  id: string;
  name: string;
  /** Null for one that couldn't be looked at. */
  pages: number | null;
  /** waiting: it never finished arriving. */
  state: "waiting" | "ready";
  checks: UploadCheck[];
  covers: "all" | "part" | null;
  sent_at: string | null;
}

export interface PortalRequest {
  /** Who's signed in. */
  email: string;
  id: string;
  wants: RequestWants;
  what: string;
  example: string | null;
  from: string | null;
  to: string | null;
  state: RequestState;
  open_until: string;
  /** It still takes something from them. */
  open: boolean;
  asked_at: string;
  matter: string;
  notes: { kind: RequestNoteKind; body: string | null; at: string }[];
  files: PortalFile[];
}

/** Null when there's nothing there for this browser: someone else's, run out, withdrawn, or never was. It isn't said which. */
export async function portalRequest(address: string, session: string | null, id: string): Promise<PortalRequest | null> {
  if (!isPortalAddress(address) || !session || !UUID.test(id)) return null;
  return asServer((q) => call<PortalRequest | null>(q, "public.portal_request($1, $2, $3)", [address, session, id]));
}

/** Where someone was going in a portal: what they were asked for, when that's what `to` names, or its first page. */
export const placeIn = (address: string, to: string | null): string => `/portal/${address}${typeof to === "string" && UUID.test(to) ? `/requests/${to}` : ""}`;

/** They have it on screen. */
export async function requestOpened(address: string, session: string | null, id: string): Promise<void> {
  await asServer((q) => q.query("select public.portal_request_opened($1, $2, $3)", [address, session, id]));
}

/** `looked` comes instead of a link when the file is there and was looked at: the answer to that never reached them. */
export type StartUpload = { ok: true; id: string; uploadUrl: string } | { ok: true; id: string; looked: Looked } | { ok: false; why: "gone" | "size" | "copy" | "many" | "unavailable" };

/** A place for one file, and a link to put it there with. */
export async function startUpload(
  address: string,
  session: string | null,
  requestId: string,
  file: { name: string; sha256: string; bytes: number },
): Promise<StartUpload> {
  if (!isPortalAddress(address) || !session || !UUID.test(requestId)) return { ok: false, why: "gone" };
  const store = evidenceStore();
  if (!store) return { ok: false, why: "unavailable" };
  const name = file.name.replaceAll("\u0000", "").slice(0, 1000);
  const place = await asServer((q) =>
    call<{ id: string; path: string } | ({ id: string } & Looked) | { error: "gone" | "size" | "copy" | "many" }>(q, "public.portal_upload_start($1, $2, $3, $4, $5, $6)", [
      address,
      session,
      requestId,
      name,
      file.sha256,
      file.bytes,
    ]),
  );
  if ("error" in place) return { ok: false, why: place.error };
  if ("checks" in place) return { ok: true, id: place.id, looked: { pages: place.pages, checks: place.checks } };
  return { ok: true, id: place.id, uploadUrl: await store.signUpload(place.path) };
}

/** What was found in a file: null pages for one that couldn't be looked at. */
export interface Looked {
  pages: number | null;
  checks: UploadCheck[];
}
/** unavailable: storage couldn't be asked. The file keeps its place, and is looked at when they try again. */
export type CheckUpload = ({ ok: true } & Looked) | { ok: false; why: "gone" | "unreadable" | "unavailable" };

/** Pages asked of the verify service at once. */
const BATCH = 50;
const LINK_SECONDS = 600;
/** How long storage may take over a file's first bytes. */
const START_MS = 15_000;

/**
 * Looks at a file that arrived: that it's the one they chose and opens, which pages can't be read, and whether its dates
 * are the ones asked for. One that doesn't open is taken out. When it can't be looked at, it says so and can still be
 * sent: whoever reviews it opens it first.
 */
export async function checkUpload(address: string, session: string | null, uploadId: string): Promise<CheckUpload> {
  if (!isPortalAddress(address) || !session || !UUID.test(uploadId)) return { ok: false, why: "gone" };
  const file = await asServer((q) =>
    call<({ path: string; sha256: string; state: "waiting" | "ready"; from: string | null; to: string | null } & Looked) | null>(q, "public.portal_upload($1, $2, $3)", [
      address,
      session,
      uploadId,
    ]),
  );
  const store = evidenceStore();
  if (!file || !store) return { ok: false, why: "gone" };
  if (file.state === "ready") return { ok: true, pages: file.pages, checks: file.checks };
  const found = await lookAt(store, file);
  if (found === "unavailable") return { ok: false, why: found };
  if (found === "unreadable") {
    await removeUpload(address, session, uploadId);
    return { ok: false, why: "unreadable" };
  }
  const kept = await asServer((q) => call<boolean>(q, "public.portal_upload_checked($1, $2, $3, $4, $5)", [address, session, uploadId, found.pages, JSON.stringify(found.checks)]));
  return kept ? { ok: true, ...found } : { ok: false, why: "gone" };
}

async function lookAt(store: EvidenceStore, file: { path: string; sha256: string; from: string | null; to: string | null }): Promise<Looked | "unreadable" | "unavailable"> {
  try {
    const records = recordsClientFromEnv();
    const source_url = await store.signRead(file.path, LINK_SECONDS);
    const pages: CheckedPage[] = [];
    let count = 1;
    for (let first = 1; first <= Math.min(count, UPLOAD_PAGES_CHECKED); first += BATCH) {
      const read = await records.readPages({ source_url, sha256: file.sha256, first_page: first, last_page: first + BATCH - 1, image_upload_urls: {} });
      count = read.page_count;
      pages.push(...read.pages);
    }
    return { pages: count, checks: uploadChecks(pages, count, file.from && file.to ? { from: file.from, to: file.to } : null) };
  } catch (err) {
    if (err instanceof VerifyRejectedError) return "unreadable";
    console.error("[spector] A client's file couldn't be looked at", errorSummary(err));
    const pdf = await startsAsPdf(store, file.path);
    if (pdf === null) return "unavailable";
    return pdf ? { pages: null, checks: [{ kind: "unchecked" }] } : "unreadable";
  }
}

/** All that's asked of a file when the verify service can't be reached: that it's there, and is a PDF. Null when storage can't say. */
async function startsAsPdf(store: EvidenceStore, path: string): Promise<boolean | null> {
  try {
    const res = await fetch(await store.signRead(path, LINK_SECONDS), { headers: { range: "bytes=0-1023" }, signal: AbortSignal.timeout(START_MS) });
    if (res.status >= 500) throw new Error(`storage returned HTTP ${res.status}`);
    const reader = res.ok ? res.body?.getReader() : undefined;
    const start = await reader?.read();
    // Never waited for: Next can hand over one of two copies of an answer, and calling off one alone never finishes.
    void reader?.cancel().catch(() => undefined);
    return Buffer.from(start?.value ?? []).subarray(0, 1024).includes("%PDF-");
  } catch (err) {
    console.error("[spector] A client's file couldn't be read back", errorSummary(err));
    return null;
  }
}

/** Takes a file out, and deletes it; the same again for one that's out already. False when it isn't theirs to take out any more. */
export async function removeUpload(address: string, session: string | null, uploadId: string): Promise<boolean> {
  if (!isPortalAddress(address) || !session || !UUID.test(uploadId)) return false;
  const path = await asServer((q) => call<string | null>(q, "public.portal_upload_remove($1, $2, $3)", [address, session, uploadId]));
  if (path === null) return false;
  await evidenceStore()
    ?.remove([path])
    .catch((err: unknown) => console.error("[spector] A file a client took out is still in storage", errorSummary(err)));
  return true;
}

export type RequestAnswer = "files" | "answer" | "none" | "help";

/** What they send, or say. False when the request doesn't take it (any more). */
export async function sendRequest(
  address: string,
  session: string | null,
  id: string,
  kind: RequestAnswer,
  words: string,
  covers: Record<string, "all" | "part">,
): Promise<boolean> {
  if (!isPortalAddress(address) || !session || !UUID.test(id)) return false;
  return asServer((q) =>
    call<boolean>(q, "public.portal_request_send($1, $2, $3, $4, $5, $6)", [address, session, id, kind, words.replaceAll("\u0000", ""), JSON.stringify(covers)]),
  );
}
