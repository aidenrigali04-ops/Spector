import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { evidenceStore, isEvidencePath, isPageImage, localFile, localLinkValid } from "./evidence-storage";

const WS = "11111111-1111-4111-8111-111111111111";
const MATTER = "22222222-2222-4222-8222-222222222222";
const FILE = "33333333-3333-4333-8333-333333333333";
const RECORD = `${WS}/${MATTER}/${FILE}.pdf`;
const PAGE = `${WS}/${MATTER}/${FILE}/p12.png`;

const env = { NODE_ENV: "test", SPECTOR_DATA_DIR: mkdtempSync(join(tmpdir(), "spector-evidence-")) };

const parts = (url: string) => {
  const u = new URL(url);
  return { path: decodeURIComponent(u.pathname.replace("/api/records/storage/", "")), op: u.searchParams.get("op"), expires: u.searchParams.get("expires"), sig: u.searchParams.get("sig") };
};

describe("record storage paths", () => {
  it("takes only the paths the database picks", () => {
    for (const kind of ["pdf", "docx", "jpg", "png", "tif"]) expect(isEvidencePath(`${WS}/${MATTER}/${FILE}.${kind}`), kind).toBe(true);
    expect(isEvidencePath(PAGE)).toBe(true);
    for (const bad of [
      `${WS}/${MATTER}/../${FILE}.pdf`,
      `${WS}/${MATTER}/${FILE}.html`,
      `${WS}/${MATTER}/${FILE}.docx/p1.png`,
      `${WS}/${MATTER}/${FILE}/p1.png/`,
      `${WS}/${MATTER}/${FILE}/p0.png`,
      `${WS}/${MATTER}/${FILE}/.signing-key`,
      `/${RECORD}`,
      `${RECORD}/x`,
      "",
    ])
      expect(isEvidencePath(bad), bad).toBe(false);
  });

  it("knows a page's image, which may be written again, from a photo filed as a record, which may not", () => {
    expect(isPageImage(PAGE)).toBe(true);
    expect(isPageImage(`${WS}/${MATTER}/${FILE}.png`)).toBe(false);
  });
});

describe("local record links", () => {
  const store = evidenceStore(env)!;

  it("a signed link is good for its own path and operation only", async () => {
    const put = parts(await store.signUpload(RECORD));
    expect(put.op).toBe("put");
    expect(await localLinkValid(env, "put", put.path, put.expires, put.sig)).toBe(true);
    expect(await localLinkValid(env, "get", put.path, put.expires, put.sig)).toBe(false);
    expect(await localLinkValid(env, "put", PAGE, put.expires, put.sig)).toBe(false);
    expect(await localLinkValid(env, "put", put.path, String(Number(put.expires) + 1), put.sig)).toBe(false);
    expect(await localLinkValid(env, "put", put.path, put.expires, null)).toBe(false);
  });

  it("an expired link is refused", async () => {
    const get = parts(await store.signRead(PAGE, -1));
    expect(get.op).toBe("get");
    expect(await localLinkValid(env, "get", get.path, get.expires, get.sig)).toBe(false);
  });

  it("saves a file under the name it was given, when it's to be kept", async () => {
    const url = await store.signRead(RECORD, 60, "Lease & notes, 2024.docx");
    expect(new URL(url).searchParams.get("download")).toBe("Lease & notes, 2024.docx");
    const got = parts(url);
    expect(await localLinkValid(env, "get", got.path, got.expires, got.sig)).toBe(true);
    expect(new URL(await store.signRead(RECORD, 60)).searchParams.has("download")).toBe(false);
  });

  it("reads what is there, and says when nothing is", async () => {
    expect(await store.read(RECORD)).toBeNull();
    mkdirSync(dirname(localFile(env, RECORD)), { recursive: true });
    writeFileSync(localFile(env, RECORD), "what came");
    expect(new TextDecoder().decode((await store.read(RECORD))!)).toBe("what came");
  });

  it("refuses to sign a path the database couldn't have picked", async () => {
    await expect(store.signUpload(`${WS}/${MATTER}/../x.pdf`)).rejects.toThrow("Not a record path.");
  });
});

describe("hosted record links", () => {
  const hosted = {
    NODE_ENV: "test",
    SPECTOR_DATABASE_URL: "postgres://someone@db.example/postgres",
    NEXT_PUBLIC_SUPABASE_URL: "https://files.example",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
    SUPABASE_SECRET_KEY: "sb_secret_test",
  };
  const answers = (respond: (url: string) => Response) => vi.stubGlobal("fetch", vi.fn(async (url: string | URL | Request) => respond(String(url instanceof Request ? url.url : url))));
  afterEach(() => vi.unstubAllGlobals());

  it("saves a file under exactly the name it was given", async () => {
    answers((url) => Response.json({ signedURL: `/object/sign/evidence/${url.split("/evidence/")[1]}?token=t` }));
    const store = evidenceStore(hosted)!;
    const name = "Smith & Jones #2 – résumé 50%.docx";
    const link = new URL(await store.signRead(RECORD, 60, name));
    expect([link.searchParams.get("token"), link.searchParams.get("download")]).toEqual(["t", name]);
    expect(new URL(await store.signRead(RECORD, 60)).searchParams.has("download")).toBe(false);
  });

  it("tells a file that isn't there from storage that doesn't answer", async () => {
    const store = evidenceStore(hosted)!;
    answers(() => Response.json({ statusCode: "404", error: "not_found", message: "Object not found" }, { status: 400 }));
    expect(await store.read(RECORD)).toBeNull();
    answers(() => Response.json({ message: "no" }, { status: 503 }));
    await expect(store.read(RECORD)).rejects.toThrow("Couldn't read a stored record file.");
    answers(() => new Response("what came"));
    expect(new TextDecoder().decode((await store.read(RECORD))!)).toBe("what came");
  });
});
