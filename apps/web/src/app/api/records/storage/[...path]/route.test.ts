import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";

/** Record storage on this computer: only through a signed link, and a download keeps the record's own name. */

vi.mock("server-only", () => ({}));
vi.stubEnv("SPECTOR_DATA_DIR", mkdtempSync(join(tmpdir(), "spector-records-")));
vi.stubEnv("SPECTOR_DATABASE_URL", undefined);

const { evidenceStore } = await import("@/lib/evidence-storage");
const { GET, PUT } = await import("./route");

const RECORD = "11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/33333333-3333-4333-8333-333333333333.docx";
const store = evidenceStore()!;
const at = (url: string) => ({ params: Promise.resolve({ path: new URL(url).pathname.replace("/api/records/storage/", "").split("/") }) });
const put = (url: string, body: string) => PUT(new Request(url, { method: "PUT", body }), at(url));
const get = (url: string) => GET(new Request(url), at(url));

afterAll(() => vi.unstubAllEnvs());

describe("record storage on this computer", () => {
  it("gives back what was put there, to whoever holds the link", async () => {
    const link = await store.signUpload(RECORD);
    expect((await put(link, "what came")).status).toBe(200);
    expect((await put(link, "something else")).status).toBe(409); // An original is written once.
    const res = await get(await store.signRead(RECORD, 60));
    expect([res.status, await res.text(), res.headers.get("content-disposition")]).toEqual([200, "what came", null]);
    expect((await get(link)).status).toBe(404); // A link to put a file is no link to read it.
    expect((await get((await store.signRead(RECORD, 60)).replace(/sig=./, "sig=x"))).status).toBe(404);
  });

  it("saves a download under the record's name, whatever is in it", async () => {
    for (const name of ["Nurse's affidavit (signed).docx", "Smith & Jones #2 – résumé 50%.docx", 'The "blue" file*.docx', "Lease, 2024; final.docx"]) {
      const said = (await get(await store.signRead(RECORD, 60, name))).headers.get("content-disposition")!;
      // Only the marks RFC 5987 lets a name keep; a browser drops the whole name for any other.
      expect(said).toMatch(/^attachment; filename\*=UTF-8''(?:[\w!#$&+.^`|~-]|%[0-9A-F]{2})+$/);
      expect(decodeURIComponent(said.split("''")[1]!)).toBe(name);
    }
  });
});
