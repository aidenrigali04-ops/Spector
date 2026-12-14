import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { evidenceStore, isEvidencePath, localLinkValid } from "./evidence-storage";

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
    expect(isEvidencePath(RECORD)).toBe(true);
    expect(isEvidencePath(PAGE)).toBe(true);
    for (const bad of [
      `${WS}/${MATTER}/../${FILE}.pdf`,
      `${WS}/${MATTER}/${FILE}.png`,
      `${WS}/${MATTER}/${FILE}/p0.png`,
      `${WS}/${MATTER}/${FILE}/.signing-key`,
      `/${RECORD}`,
      `${RECORD}/x`,
      "",
    ])
      expect(isEvidencePath(bad), bad).toBe(false);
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

  it("refuses to sign a path the database couldn't have picked", async () => {
    await expect(store.signUpload(`${WS}/${MATTER}/../x.pdf`)).rejects.toThrow("Not a record path.");
  });
});
