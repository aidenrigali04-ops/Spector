import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openLocalDb, seedLocalFirm, SEED, type SpectorDb } from "@spector/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/** The intake form sent to a client, against a local Postgres on disk with the seeded firm (Marrow & Lisle LLP). */

let db: SpectorDb | null = null;
const { dana, sam } = SEED.people;
let me: string = dana;
let role = "owner";
vi.mock("@/lib/db", () => ({ firmDbOn: () => true, firmDbFromEnv: async () => db }));
vi.mock("@/server/viewer", () => ({
  administers: (r: string) => r === "owner" || r === "admin",
  getViewer: async () => ({ id: me, role, firm: { id: SEED.firmId, name: "Marrow & Lisle LLP", timezone: "America/New_York" } }),
}));

const { answerIntakeLink, clientIntake, formReady, openIntakeLink, sendIntakeForm } = await import("./intake-links");
const { inquiriesForClient } = await import("./intake");
const { firmForms, formChoices, formsAt, formToEdit, makeForms, moreAnswers, publishForm, saveForm, turnOffForm } = await import("./intake-forms");

const MIGRATIONS = fileURLToPath(new URL("../../../../supabase/migrations/", import.meta.url));
const { bellhaven } = SEED.clients;
let dir: string;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "spector-intake-links-"));
  db = await openLocalDb(join(dir, "db"), MIGRATIONS);
  await seedLocalFirm(db);
}, 120_000);
afterAll(async () => {
  await db?.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("sending the intake form", () => {
  it("waits for the firm's brand, then makes a link whose answers go beside the client", async () => {
    await db!.asServer((q) => q.query("delete from public.brand_kits where workspace_id = $1", [SEED.firmId]));
    expect(await formReady()).toBe("publish");
    expect(await clientIntake(bellhaven)).toEqual({ open: false, canSend: true, canPublish: true, forms: [], practiceArea: null, waiting: null });
    expect(await sendIntakeForm(bellhaven)).toEqual({ ok: false, message: "Publish your firm's brand first: it gives the intake form its address." });
    await db!.asServer((q) =>
      q.query("insert into public.brand_kits (workspace_id, stage, color, font, portal_address, sender_name, updated_by) values ($1, 'published', '#2457f5', 'inter', 'marrow-lisle', 'Marrow & Lisle LLP', $2)", [SEED.firmId, dana]),
    );
    expect(await formReady()).toBe("ready");

    const sent = await sendIntakeForm(bellhaven);
    if (!sent.ok) throw new Error(sent.message);
    const [, , address, token] = sent.link.path.split("/") as [string, string, string, string];
    expect(address).toBe("marrow-lisle");
    expect((await clientIntake(bellhaven))!.waiting).toMatchObject({ by: "Dana Okafor" });
    expect(await openIntakeLink(address, token)).toMatchObject({ answered: false, name: expect.stringContaining("Bellhaven") });

    const id = randomUUID();
    const answer = { id, summary: "They stopped paying us.", otherParties: ["Tidewater Freight"] };
    const taken = await answerIntakeLink(address, token, answer);
    expect(taken).toEqual({ ok: true, booking: expect.stringMatching(/^[0-9a-f]{64}$/) });
    expect(await answerIntakeLink(address, token, answer)).toEqual({ ok: true, booking: null });
    expect(await answerIntakeLink(address, token, { ...answer, id: randomUUID() })).toEqual({ ok: false, error: "answered" });
    expect(await openIntakeLink(address, token)).toEqual({ answered: true });
    expect((await clientIntake(bellhaven))!.waiting).toBeNull();
    expect((await inquiriesForClient(bellhaven))[0]).toMatchObject({ id, source: "sent", summary: "They stopped paying us.", matchesClient: false, review: "pending" });
  });

  it("opens the firm's form it was sent, and keeps what was answered with each question as it was asked", async () => {
    const made = await makeForms(["family"]);
    if (!made.ok) throw new Error(made.message);
    const id = made.ids[0]!;
    expect(await formChoices()).toEqual([]);
    expect(await sendIntakeForm(bellhaven, id)).toEqual({ ok: false, message: "That form isn't live any more. Choose another." });
    const draft = (await formToEdit(id))!;
    expect(draft).toMatchObject({ name: "Family law", live: false, answers: 0, canEdit: true });
    expect(await publishForm(id, draft.seen)).toMatchObject({ ok: true });
    const general = { id: null, name: "Spector's short form", practiceArea: null };
    expect(await formChoices()).toEqual([{ id, name: "Family law", practiceArea: "Family law" }, general]);

    const sent = await sendIntakeForm(bellhaven, id);
    if (!sent.ok) throw new Error(sent.message);
    const token = sent.link.path.split("/").at(-1)!;
    expect(await clientIntake(bellhaven)).toMatchObject({ forms: [{ id }, general], waiting: { form: id } });
    expect(await openIntakeLink("marrow-lisle", token)).toMatchObject({ answered: false, form: id });
    const [open] = await formsAt("marrow-lisle");
    expect(open).toMatchObject({ id, name: "Family law", covers: expect.any(String), general: false });
    // What it needs isn't there yet, and a version that isn't this firm's is nothing.
    expect(await moreAnswers("marrow-lisle", { version: open!.version, answers: {} }, [])).toBeNull();
    expect(await moreAnswers("marrow-lisle", { version: randomUUID(), answers: {} }, [])).toBeNull();
    const more = await moreAnswers("marrow-lisle", { version: open!.version, answers: { safe: "Yes", about: ["Adoption", "Custody or visits"], how: "never asked" } }, []);
    // Turned off while they had it open: they still send what they were asked.
    expect(await turnOffForm(id)).toEqual({ ok: true });
    expect(await answerIntakeLink("marrow-lisle", token, { id: randomUUID(), summary: "A step-parent adoption.", otherParties: [] }, more!)).toMatchObject({ ok: true });
    expect((await inquiriesForClient(bellhaven)).find((i) => i.summary === "A step-parent adoption.")).toMatchObject({
      form: "Family law",
      answers: [
        { id: "safe", question: "Is it safe for us to call, text or email you?", answer: ["Yes"] },
        { id: "about", answer: ["Custody or visits", "Adoption"] },
      ],
    });
    expect(await firmForms()).toMatchObject({ forms: [{ id, live: false, answers: 1 }], isFirm: true, canEdit: true });
  });

  it("keeps a form as it's written, never over someone else's changes, and tidies what it publishes", async () => {
    const made = await makeForms(["blank"]);
    if (!made.ok) throw new Error(made.message);
    const id = made.ids[0]!;
    const first = (await formToEdit(id))!;
    const half = { ask: { label: " What went wrong? ", help: "" }, questions: [{ id: "q-1", type: "one", label: "", options: ["Shingle ", ""] }] };
    const one = await saveForm(id, first.seen, { name: "  Roof   claims ", draft: half });
    if (!one.ok) throw new Error(one.message);
    expect(await formToEdit(id)).toMatchObject({ name: "Roof claims", draft: half, seen: one.seen });
    expect(await saveForm(id, first.seen, { name: "Mine", draft: half })).toMatchObject({ ok: false, changed: true });
    expect(await saveForm(id, one.seen, { name: "family LAW", draft: half })).toMatchObject({ ok: false, field: "name" });
    expect(await saveForm(id, one.seen, { name: "", draft: half })).toMatchObject({ ok: false, field: "name" });
    expect(await saveForm(id, one.seen, { name: "Roof claims", draft: { questions: "no" } })).toMatchObject({ ok: false });
    expect(await publishForm(id, one.seen)).toMatchObject({ ok: false, problems: [{ question: "q-1", message: "Write the question" }, { question: "q-1" }] });

    const whole = { ...half, questions: [{ ...half.questions[0]!, label: "What kind of roof? ", options: ["Shingle ", "Tile", " "] }] };
    const two = await saveForm(id, one.seen, { name: "Roof claims", draft: whole });
    if (!two.ok) throw new Error(two.message);
    expect(await publishForm(id, one.seen)).toMatchObject({ ok: false, changed: true });
    const out = await publishForm(id, two.seen);
    if (!out.ok) throw new Error(out.message);
    expect(await formToEdit(id)).toMatchObject({ live: true, changed: false, seen: out.seen, draft: { ask: { label: "What went wrong?" }, questions: [{ label: "What kind of roof?", options: ["Shingle", "Tile"] }] } });
    // Kept again after it's out: the firm sees it, and people don't until it's published.
    const three = await saveForm(id, out.seen, { name: "Roofs", draft: whole });
    expect(three.ok).toBe(true);
    expect(await formToEdit(id)).toMatchObject({ name: "Roofs", live: true, changed: true });
    expect((await formsAt("marrow-lisle")).map((f) => f.name)).toContain("Roof claims");
    role = "attorney";
    expect(await saveForm(id, out.seen, { name: "Roofs", draft: whole })).toEqual({ ok: false, message: "An owner or an admin changes the firm's forms." });
    role = "owner";
    expect(await turnOffForm(id)).toEqual({ ok: true });
  });

  it("opens nothing for a link that isn't one, and nothing of a client the reader can't see", async () => {
    expect(await openIntakeLink("marrow-lisle", "nope")).toBeNull();
    expect(await openIntakeLink("marrow-lisle", "0".repeat(64))).toBeNull();
    expect(await answerIntakeLink("marrow-lisle", "0".repeat(64), { id: randomUUID(), summary: "Hello", otherParties: [] })).toEqual({ ok: false, error: "link" });
    expect(await clientIntake(randomUUID())).toBeNull();
    expect(await clientIntake("not-an-id")).toBeNull();
    me = sam;
    role = "attorney";
    expect(await clientIntake(bellhaven)).toMatchObject({ open: true, canSend: true, canPublish: false });
    me = dana;
    role = "owner";
  });
});
