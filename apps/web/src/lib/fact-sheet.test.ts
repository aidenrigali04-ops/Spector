import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { ChatEvent } from "@spector/core";
import {
  claimRecordProcessing,
  fileRecord,
  listActivity,
  listFacts,
  memberOf,
  openLocalDb,
  SEED,
  seedLocalFirm,
  writeRecordPages,
  type LocalDb,
  type MemberRow,
} from "@spector/db";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
// Recorded sources and a stand-in verify service: never a paid call, never the network.
import { fixtureCheckDeps } from "../../../../packages/brain/test/conversation-sources";

/**
 * C5: the fact sheet's server half, with the real migrations, seed and row-level security. Spector proposes
 * facts after a matter chat's answer; nothing is stored until a person adds one. Priya is walled off from
 * Ridgeway: its id answers her exactly like a missing one.
 */

vi.mock("next/server", () => ({
  connection: async () => undefined,
  after: (task: () => unknown) => void task(),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  redirect: (to: string) => {
    throw new Error(`redirect:${to}`);
  },
}));
let member: MemberRow | null = null;
vi.mock("@/lib/member", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/member")>();
  return {
    ...actual,
    currentMember: async () => member,
    requireMember: async () => {
      if (!member) throw new Error("redirect:/sign-in");
      return member;
    },
  };
});
let db: LocalDb;
vi.mock("@/lib/local-db", async (importActual) => {
  const actual = await importActual<typeof import("@/lib/local-db")>();
  return {
    ...actual,
    localDbFromEnv: async (env: Record<string, string | undefined>) =>
      actual.localDbOn(env) ? db : null,
  };
});
// The selection's sources, without the network: a CourtListener opinion and a check run's stored events.
const OPINION_TEXT =
  "We conclude now that Bowers was not correct when it was decided, and it is not correct today. It ought not to remain binding precedent.";
let runEvents: unknown[] | null = null;
vi.mock("@/lib/selection-texts", () => ({
  opinionText: async (clusterId: number) => (clusterId === 130160 ? OPINION_TEXT : null),
  readableRunEvents: async () => runEvents,
}));
vi.mock("@/lib/checks-deps", () => ({
  citeCheckDeps: async () => fixtureCheckDeps(),
  verifyClientFromEnv: () => ({ documentText: async () => ({ text: "" }) }),
}));

const { POST: CREATE } = await import("@/app/api/chats/route");
const { POST: SEND } = await import("@/app/api/chats/[id]/messages/route");
const {
  addFactAction,
  addToClientContextAction,
  approveFactAction,
  classifyFactAction,
  correctFactAction,
  factSourcePages,
  factSourceRecords,
  factSourceText,
  linkFactSource,
  retireFactAction,
} = await import("@/app/(paper)/(app)/matters/[id]/actions");
const { readChatStream } = await import("./chat-stream-client");
const { FACT_CONFLICT_COPY, FACT_LABEL_REQUIRED, FACT_NEEDS_SOURCE_COPY, FACT_NOT_FOUND_COPY, FACT_REASON_REQUIRED, FACT_UNCHANGED_COPY, SELECTION_TOO_LONG, SOURCE_MOVED_COPY, SOURCE_PASSAGE_REQUIRED, SOURCE_SAME_COPY, SOURCE_TOO_LONG } =
  await import("./fact-sheet-copy");
const { isGeneralAnswer } = await import("@spector/core");

const LEASE = "THIS LEASE is made on 1 April 2024.\nThe term of this lease ends on 31 March 2027.";
const dispute = SEED.matters.contractDispute;
const ridgeway = SEED.matters.ridgewayAcquisition;
const MISSING = "0badc0de-0000-4000-8000-000000000000";
const PROPOSAL = {
  kind: "key_date",
  label: "Lease ends",
  value: "31 March 2027",
  quote: "The term of this lease ends on 31 March 2027.",
} as const;

let dana: MemberRow;
let sam: MemberRow;
let priya: MemberRow;

beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), "spector-facts-"));
  db = await openLocalDb(
    join(dir, "db"),
    resolve(process.cwd(), "..", "..", "supabase", "migrations"),
  );
  await seedLocalFirm(db);
  dana = (await memberOf(db, SEED.people.dana, SEED.firmId))!;
  sam = (await memberOf(db, SEED.people.sam, SEED.firmId))!;
  priya = (await memberOf(db, SEED.people.priya, SEED.firmId))!;
}, 120_000);

afterAll(async () => {
  await db?.close();
});

beforeEach(() => {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("SPECTOR_FIXTURE_MODE", "true");
  vi.stubEnv("SPECTOR_CHAT_LIVE", "");
  vi.stubEnv("VERCEL", "");
  member = dana;
});
afterEach(() => vi.unstubAllEnvs());

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};

let lastChat = "";
async function ask(body: Record<string, unknown>, text: string): Promise<ChatEvent[]> {
  const made = await CREATE(
    new Request("http://localhost/api/chats", {
      method: "POST",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
    }),
  );
  const { id } = (await made.json()) as { id: string };
  lastChat = id;
  const res = await SEND(
    new Request(`http://localhost/api/chats/${id}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text, mode: "quick", document: { name: "Lease.pdf", text: LEASE } }),
    }),
    { params: Promise.resolve({ id }) } as never,
  );
  const out: ChatEvent[] = [];
  await readChatStream(res, (e) => out.push(e));
  return out;
}

describe("proposals in a matter chat", () => {
  it("arrive after final, and are in no table until a person adds one", async () => {
    const events = await ask({ matterId: dispute }, "When does the lease end?");
    // The next prompts and the facts follow `final`, each as soon as it is ready.
    expect(events.map((e) => e.type).slice(-3).sort()).toEqual(["facts", "final", "suggestions"]);
    expect(events.find((e) => e.type === "facts")).toEqual({ type: "facts", proposals: [PROPOSAL] });
    expect(await listFacts(db, dana, dispute)).toEqual([]);

    expect(await approveFactAction(dispute, PROPOSAL)).toEqual({ ok: true });
    expect(await listFacts(db, dana, dispute)).toMatchObject([
      {
        label: "Lease ends",
        value: "31 March 2027",
        sourceQuote: PROPOSAL.quote,
        approvedByName: "Dana Okafor",
      },
    ]);
    const lines = (await listActivity(db, dana, dispute)).filter(
      (a) => a.action === "matter_fact_added",
    );
    expect(lines).toHaveLength(1);
  }, 60_000);

  it("an unfiled chat proposes nothing, and a fact already on the sheet isn't proposed again", async () => {
    expect((await ask({}, "When does the lease end?")).map((e) => e.type)).not.toContain("facts");
    expect((await ask({ matterId: dispute }, "When does the lease end?")).map((e) => e.type)).not.toContain("facts");
  }, 60_000);
});

describe("the fact sheet's actions", () => {
  const change = (f: { id: string; versionId: string }) => ({ factId: f.id, matterId: dispute, expectedVersion: f.versionId, reason: "Checked the docket" });

  it("add, correct, label and retire as the member, each with its field errors", async () => {
    member = sam;
    expect(
      await addFactAction(
        undefined,
        form({ matterId: dispute, kind: "court", label: "", value: "S.D.N.Y." }),
      ),
    ).toEqual({
      error: FACT_LABEL_REQUIRED,
      field: "label",
    });
    expect(
      await addFactAction(
        undefined,
        form({ matterId: dispute, kind: "court", label: "Court", value: "S.D.N.Y." }),
      ),
    ).toBeUndefined();
    const court = (await listFacts(db, sam, dispute)).find((f) => f.label === "Court")!;
    expect(
      await correctFactAction(undefined, form({ ...change(court), kind: "court", label: "Court", value: "E.D.N.Y.", reason: "" })),
    ).toEqual({ error: FACT_REASON_REQUIRED, field: "reason" });
    expect(
      await correctFactAction(undefined, form({ ...change(court), kind: "court", label: "Court", value: "E.D.N.Y." })),
    ).toBeUndefined();
    // Someone still looking at the first version: nothing of theirs is saved.
    expect(
      await correctFactAction(undefined, form({ ...change(court), kind: "court", label: "Court", value: "D.N.J." })),
    ).toEqual({ error: FACT_CONFLICT_COPY });
    const edited = (await listFacts(db, sam, dispute)).find((f) => f.id === court.id)!;
    // Saving what the fact already says is said as that, not as "not found".
    expect(
      await correctFactAction(undefined, form({ ...change(edited), kind: "court", label: "Court", value: "E.D.N.Y." })),
    ).toEqual({ error: FACT_UNCHANGED_COPY });
    // Typed in, with no source: it can be labelled, but never verified.
    expect(await classifyFactAction(undefined, form({ ...change(edited), classification: "verified" }))).toEqual({ error: FACT_NEEDS_SOURCE_COPY });
    expect(await classifyFactAction(undefined, form({ ...change(edited), classification: "client_reported" }))).toBeUndefined();
    expect((await listFacts(db, sam, dispute)).find((f) => f.id === court.id)).toMatchObject({
      value: "E.D.N.Y.",
      updatedByName: "Sam Reyes",
    });
    const labelled = (await listFacts(db, sam, dispute)).find((f) => f.id === court.id)!;
    expect(labelled.classification).toBe("client_reported");
    expect(await retireFactAction(undefined, form({ ...change(labelled), retired: "true" }))).toBeUndefined();
    expect((await listFacts(db, sam, dispute)).some((f) => f.id === court.id)).toBe(false);
    // Retired, never deleted: it is still there with its history, and can come back.
    const retired = (await listFacts(db, sam, dispute, { retired: true })).find((f) => f.id === court.id)!;
    expect(retired.retiredAt).not.toBeNull();
    expect(await retireFactAction(undefined, form({ ...change(retired), retired: "false" }))).toBeUndefined();
    expect((await listFacts(db, sam, dispute)).some((f) => f.id === court.id)).toBe(true);
  });

  it("links a typed-in fact to a passage of the matter's records, and then it can be verified", async () => {
    member = sam;
    const text = "Notice. The lease ends on June 30, 2027.";
    const words = "The lease ends on June 30, 2027.";
    const add = async (matterId: string, name: string, sha: string) => {
      const r = await fileRecord(db, dana, matterId, { name, sha256: sha.padStart(64, "0"), bytes: 100 });
      if (r.outcome !== "filed") throw new Error(r.outcome);
      await claimRecordProcessing(db, r.id);
      await writeRecordPages(db, r.id, [{ pageNo: 1, text, textSource: "layer", quality: "ok" }, { pageNo: 2, text: "", textSource: "none", quality: "blank", qualityReason: "Blank page" }]);
      return r.id;
    };
    const file = await add(dispute, "Lease.pdf", "fac1");
    const walled = await add(ridgeway, "Deed.pdf", "fac2");
    expect(await addFactAction(undefined, form({ matterId: dispute, kind: "key_date", label: "Term ends", value: "June 30, 2027" }))).toBeUndefined();
    const fact = async () => (await listFacts(db, sam, dispute)).find((f) => f.label === "Term ends")!;
    const start = text.indexOf(words);

    // Only pages with text of their own are offered, and a page's text is read when it's picked.
    expect(await factSourceRecords(dispute)).toMatchObject({ ok: true, found: expect.arrayContaining([{ id: file, name: "Lease.pdf" }]) });
    const pages = await factSourcePages(file);
    expect(pages).toEqual({ ok: true, found: [{ id: expect.any(String), pageNo: 1, printedPage: null, typed: false }] });
    const pageId = (pages as { found: { id: string }[] }).found[0]!.id;
    expect(await factSourceText(file, 1)).toEqual({ ok: true, found: { id: pageId, text } });

    const passage = { pageId, start, end: start + words.length, quote: words };
    const link = async (over: object = {}) => linkFactSource({ matterId: dispute, factId: (await fact()).id, expectedVersion: (await fact()).versionId, passage, ...over });
    expect(await link({ passage: { ...passage, end: start } })).toEqual({ ok: false, error: SOURCE_PASSAGE_REQUIRED });
    expect(await link({ passage: { ...passage, quote: "   " } })).toEqual({ ok: false, error: SOURCE_PASSAGE_REQUIRED });
    expect(await link({ passage: { ...passage, quote: "x".repeat(1001) } })).toEqual({ ok: false, error: SOURCE_TOO_LONG });
    expect(await link({ passage: { ...passage, quote: "The lease ends on June 31, 2027." } })).toEqual({ ok: false, error: SOURCE_MOVED_COPY });
    expect(await link({ factId: "nope" })).toEqual({ ok: false, error: FACT_NOT_FOUND_COPY });
    const opened = (await fact()).versionId;
    expect(await link()).toEqual({ ok: true });
    expect(await link({ expectedVersion: opened })).toEqual({ ok: false, error: FACT_CONFLICT_COPY });
    expect(await link()).toEqual({ ok: false, error: SOURCE_SAME_COPY });
    expect(await fact()).toMatchObject({ sourceQuote: words, source: { kind: "record", title: "Lease.pdf", ref: `/matters/${dispute}/records/${file}?p=1&s=${start}-${start + words.length}&r=1#passage` } });
    expect(await classifyFactAction(undefined, form({ ...change(await fact()), classification: "verified" }))).toBeUndefined();
    expect(await link({ passage: null })).toEqual({ ok: true });
    expect(await fact()).toMatchObject({ classification: "unresolved", source: null, sourceQuote: null });

    // A walled matter's records are none, its pages too, and its fact isn't there.
    member = priya;
    expect(await factSourceRecords(ridgeway)).toEqual({ ok: true, found: [] });
    expect(await factSourcePages(walled)).toEqual({ ok: true, found: [] });
    expect(await factSourceText(walled, 1)).toEqual({ ok: true, found: null });
  });

  it("Priya gets the same answer for a walled matter's facts as for missing ones", async () => {
    member = dana;
    expect(
      await addFactAction(
        undefined,
        form({ matterId: ridgeway, kind: "party", label: "Buyer", value: "Ridgeway Holdings LLC" }),
      ),
    ).toBeUndefined();
    const buyer = (await listFacts(db, dana, ridgeway))[0]!;

    member = priya;
    const notFound = { error: FACT_NOT_FOUND_COPY };
    const add = (matterId: string) =>
      addFactAction(undefined, form({ matterId, kind: "other", label: "Note", value: "x" }));
    expect(await add(ridgeway)).toEqual(notFound);
    expect(await add(MISSING)).toEqual(notFound);
    expect(await approveFactAction(ridgeway, PROPOSAL)).toEqual({
      ok: false,
      error: FACT_NOT_FOUND_COPY,
    });
    expect(await approveFactAction(MISSING, PROPOSAL)).toEqual({
      ok: false,
      error: FACT_NOT_FOUND_COPY,
    });
    const edit = (factId: string) =>
      correctFactAction(
        undefined,
        form({ factId, matterId: ridgeway, expectedVersion: buyer.versionId, reason: "Mine", kind: "party", label: "Buyer", value: "Priya" }),
      );
    expect(await edit(buyer.id)).toEqual(notFound);
    expect(await edit(MISSING)).toEqual(notFound);
    expect(
      await retireFactAction(undefined, form({ factId: buyer.id, matterId: ridgeway, expectedVersion: buyer.versionId, reason: "Mine", retired: "true" })),
    ).toEqual(notFound);
    expect(
      await retireFactAction(undefined, form({ factId: MISSING, matterId: ridgeway, expectedVersion: buyer.versionId, reason: "Mine", retired: "true" })),
    ).toEqual(notFound);
    expect(await listFacts(db, dana, ridgeway)).toMatchObject([
      { id: buyer.id, value: "Ridgeway Holdings LLC" },
    ]);
  });

  it("signed out goes to sign-in", async () => {
    member = null;
    await expect(approveFactAction(dispute, PROPOSAL)).rejects.toThrow("redirect:/sign-in");
  });
});

describe("Add to client context", () => {
  const PASSAGE = "Bowers was not correct when it was decided, and it is not correct today.";
  const SOURCE = {
    kind: "case",
    ref: "https://www.courtlistener.com/opinion/130160/lawrence-v-texas/",
    title: "Lawrence v. Texas",
  };

  it("adds the selection word for word, with its source, who added it and when, and an activity line", async () => {
    expect(
      await addToClientContextAction(dispute, { text: `  ${PASSAGE}\n`, source: SOURCE }),
    ).toEqual({ ok: true });
    const fact = (await listFacts(db, dana, dispute)).find((f) => f.value === PASSAGE);
    expect(fact).toMatchObject({
      kind: "other",
      label: "From Lawrence v. Texas",
      sourceQuote: PASSAGE,
      source: SOURCE,
      approvedById: dana.userId,
    });
    const line = (await listActivity(db, dana, dispute)).find(
      (a) => a.action === "matter_fact_added" && a.detail.label === "From Lawrence v. Texas",
    );
    expect(line?.detail).toEqual({ label: "From Lawrence v. Texas", source: "case" });
  });

  it("refuses a walled matter like a missing one, a long selection, and an unknown source", async () => {
    member = priya;
    const walled = await addToClientContextAction(ridgeway, { text: PASSAGE, source: SOURCE });
    expect(walled).toEqual({ ok: false, error: FACT_NOT_FOUND_COPY });
    expect(await addToClientContextAction(MISSING, { text: PASSAGE, source: SOURCE })).toEqual(
      walled,
    );
    member = dana;
    expect(
      await addToClientContextAction(dispute, { text: "x".repeat(1001), source: SOURCE }),
    ).toEqual({ ok: false, error: SELECTION_TOO_LONG });
    expect(
      await addToClientContextAction(dispute, {
        text: PASSAGE,
        source: { ...SOURCE, kind: "email" },
      }),
    ).toEqual({ ok: false, error: FACT_NOT_FOUND_COPY });
  });
});

describe("Add to client context checks the source", () => {
  const CASE = {
    kind: "case",
    ref: "https://www.courtlistener.com/opinion/130160/lawrence-v-texas/",
    title: "Lawrence v. Texas",
  };

  it("keeps text not found word for word in its source as the member's note, never as a quote", async () => {
    const invented = "Lawrence held that every statute about privacy is void.";
    expect(await addToClientContextAction(dispute, { text: invented, source: CASE })).toEqual({
      ok: true,
      note: true,
    });
    expect((await listFacts(db, dana, dispute)).find((f) => f.value === invented)).toMatchObject({
      label: "Note on Lawrence v. Texas",
      sourceQuote: null,
      source: CASE,
    });
  });

  it("refuses a link that isn't CourtListener's for a case, or Spector's own path for a check or chat", async () => {
    for (const source of [
      { ...CASE, ref: "javascript:alert(1)" },
      { ...CASE, ref: "http://www.courtlistener.com/opinion/130160/x/" },
      { ...CASE, ref: "https://courtlistener.com.evil.example/opinion/1/x/" },
      { kind: "chat", ref: "https://example.com/chats/1", title: "A chat" },
      { kind: "chat", ref: "/chats/not-a-uuid", title: "A chat" },
      { kind: "check", ref: "/checks/../admin", title: "A check" },
    ]) {
      expect(
        await addToClientContextAction(dispute, { text: "Bowers was not correct", source }),
      ).toEqual({
        ok: false,
        error: FACT_NOT_FOUND_COPY,
      });
    }
  });

  it("quotes from a chat's stored answer and a check's stored results; text they don't hold is a note", async () => {
    const events = await ask({ matterId: dispute }, "When does the lease end?");
    const answer = events.find((e) => e.type === "answer");
    if (answer?.type !== "answer" || isGeneralAnswer(answer.answer))
      throw new Error("expected an answer");
    const line = answer.answer.bottomLine.trim();
    const chat = { kind: "chat", ref: `/chats/${lastChat}`, title: "When does the lease end?" };
    expect(await addToClientContextAction(dispute, { text: line, source: chat })).toEqual({
      ok: true,
    });
    expect((await listFacts(db, dana, dispute)).find((f) => f.value === line)).toMatchObject({
      sourceQuote: line,
      source: chat,
    });

    member = sam;
    expect(
      await addToClientContextAction(dispute, { text: "made up for the record", source: chat }),
    ).toEqual({
      ok: true,
      note: true,
    });
    member = dana;

    runEvents = [
      {
        type: "check_completed",
        reason: "No negative treatment found in CourtListener as of 2026-12-07",
      },
    ];
    const check = { kind: "check", ref: "/checks/wrun_01ABC", title: "Brief.pdf" };
    const found = "No negative treatment found in CourtListener";
    expect(await addToClientContextAction(dispute, { text: found, source: check })).toEqual({
      ok: true,
    });
    runEvents = null;
    expect(
      await addToClientContextAction(dispute, {
        text: "No negative treatment found",
        source: check,
      }),
    ).toEqual({
      ok: true,
      note: true,
    });
  });
});
