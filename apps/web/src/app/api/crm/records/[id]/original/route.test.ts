import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** A record's original, to save: only for someone who can open the record, under its own name. */

vi.mock("server-only", () => ({}));
const currentMember = vi.fn();
vi.mock("@/lib/member", () => ({ currentMember: () => currentMember() }));
vi.mock("@/lib/firm", () => ({ firmContext: async () => ({ db: {}, member: { userId: "u1", firmId: "f1" } }) }));
const getRecord = vi.fn();
vi.mock("@spector/db", async (importActual) => ({ ...(await importActual<typeof import("@spector/db")>()), getRecord: (...a: unknown[]) => getRecord(...a) }));
const signRead = vi.fn();
vi.mock("@/lib/evidence-storage", () => ({ evidenceStore: () => ({ signRead }) }));

const { GET } = await import("./route");
const ID = "5eed0000-0000-4000-8000-0000000e0001";
const get = (id: string) => GET(new Request(`http://localhost/api/crm/records/${id}/original`), { params: Promise.resolve({ id }) });

const logged = vi.spyOn(console, "error").mockImplementation(() => {});
beforeEach(() => {
  currentMember.mockResolvedValue({ userId: "u1" });
  getRecord.mockResolvedValue({ id: ID, name: "Smith & Jones #2", type: "image/jpeg", storagePath: "w/m/r.jpg" });
  signRead.mockResolvedValue("https://storage.example/signed");
});
afterEach(() => vi.clearAllMocks());

describe("a record's original", () => {
  it("is a short-lived link to it, under its name", async () => {
    const res = await get(ID);
    expect([res.status, res.headers.get("location"), res.headers.get("cache-control")]).toEqual([302, "https://storage.example/signed", "private, no-store"]);
    expect(getRecord).toHaveBeenCalledWith({}, { userId: "u1", firmId: "f1" }, ID);
    expect(signRead).toHaveBeenCalledWith("w/m/r.jpg", 60, "Smith & Jones #2.jpg");
  });

  it("isn't there for a visitor, for someone who can't open the record, or once it's removed", async () => {
    currentMember.mockResolvedValueOnce(null);
    expect((await get(ID)).status).toBe(401);
    getRecord.mockResolvedValueOnce(null);
    expect((await get(ID)).status).toBe(404);
    getRecord.mockResolvedValueOnce({ id: ID, name: "Removed", type: "image/jpeg", storagePath: "w/m/r.jpg", removedAt: "2026-03-01T00:00:00.000Z" });
    expect((await get(ID)).status).toBe(404);
    expect((await get("../../etc")).status).toBe(404);
    expect(signRead).not.toHaveBeenCalled();
  });

  it("says to try again when storage doesn't answer, and logs no name", async () => {
    signRead.mockRejectedValueOnce(new Error("Couldn't sign Smith & Jones"));
    const res = await get(ID);
    expect([res.status, await res.text()]).toEqual([500, "This record can't be downloaded right now. Try again."]);
    expect(JSON.stringify(logged.mock.calls)).not.toContain("Smith");
  });
});
