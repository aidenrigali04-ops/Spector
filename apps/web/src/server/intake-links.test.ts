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
    expect(await clientIntake(bellhaven)).toEqual({ open: false, canSend: true, canPublish: true, waiting: null });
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
