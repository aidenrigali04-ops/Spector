import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * How a record's Documents section reads its list: one read however many times the section mounts at once, and a
 * fresh one each time it's shown again, so a document removed or added elsewhere a moment ago is never missing or
 * left behind.
 */

vi.mock("@/app/(paper)/(app)/docs/actions", () => ({ createDocument: vi.fn() }));
const { readRecordDocuments } = await import("./record-documents");

const ID = "5eed0000-0000-4000-8000-0000000c11e1";
const LIST = {
  clientId: ID,
  count: 1,
  docs: [
    {
      id: "d",
      title: "Brief",
      owner: "Dana Okafor",
      when: "10:42 AM",
      exact: "Dec 7, 2026, 10:42 AM",
    },
  ],
};

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn(async () => new Response(JSON.stringify(LIST), { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a record's documents", () => {
  it("are read once for the section mounting twice at once", async () => {
    const [a, b] = await Promise.all([
      readRecordDocuments("client", ID),
      readRecordDocuments("client", ID),
    ]);
    expect(a).toEqual(LIST);
    expect(b).toEqual(LIST);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(`/api/docs/records/client/${ID}`);
  });

  it("are read again when the record is shown again, however soon", async () => {
    await readRecordDocuments("matter", ID);
    await readRecordDocuments("matter", ID);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("aren't kept when the read fails: the next one tries again", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "unavailable" }), { status: 500 }),
    );
    await expect(readRecordDocuments("client", "failing")).rejects.toThrow("500");
    await expect(readRecordDocuments("client", "failing")).resolves.toEqual(LIST);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
