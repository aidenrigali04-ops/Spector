import { mkdtempSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isMessageFilePath, localFile, localLinkValid, messageFileStore, nameInHeader } from "./message-file-storage";

const WS = "11111111-1111-4111-8111-111111111111";
const CHANNEL = "22222222-2222-4222-8222-222222222222";
const PATH = `${WS}/${CHANNEL}/33333333-3333-4333-8333-333333333333`;
const OTHER = `${WS}/${CHANNEL}/44444444-4444-4444-8444-444444444444`;
const docx = { name: "Motion (final) – Señor & Co.docx", mime: "application/msword", inline: false };

it("takes only the paths the database picks", () => {
  expect(isMessageFilePath(PATH)).toBe(true);
  for (const bad of [`${WS}/${CHANNEL}/../x`, `${PATH}.pdf`, `${PATH}/x`, `/${PATH}`, `${WS}/${CHANNEL}`, `${WS}/${CHANNEL}/.signing-key`, ""])
    expect(isMessageFilePath(bad), bad).toBe(false);
});

it("names a download so that every browser keeps it, brackets and apostrophes too", () => {
  expect(nameInHeader("O'Brien – Exhibit (A)*.pdf")).toBe("filename*=UTF-8''O%27Brien%20%E2%80%93%20Exhibit%20%28A%29%2A.pdf");
  expect(decodeURIComponent(nameInHeader(docx.name))).toBe(`filename*=UTF-8''${docx.name}`);
});

describe("in Supabase Storage", () => {
  const env = {
    NODE_ENV: "test",
    SPECTOR_DATABASE_URL: "postgres://someone@db.example/postgres",
    NEXT_PUBLIC_SUPABASE_URL: "https://files.example",
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test",
    SUPABASE_SECRET_KEY: "sb_secret_test",
  };
  const asked = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
  const answer = (body: unknown, status = 200) => asked.mockResolvedValueOnce(Response.json(body, { status }));
  const store = () => messageFileStore(env)!;
  beforeEach(() => void vi.stubGlobal("fetch", (url: URL | string, init: RequestInit) => asked(String(url), init)));
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    asked.mockReset();
  });

  it("a download is saved under the file's own name, and a picture shows in the page", async () => {
    answer({ signedURL: `/object/sign/message-files/${PATH}?token=t` });
    const url = new URL(await store().signRead(PATH, 300, docx));
    expect(url.pathname).toBe(`/storage/v1/object/sign/message-files/${PATH}`);
    expect(url.searchParams.get("token")).toBe("t");
    expect(url.searchParams.get("download")).toBe(docx.name);
    expect(JSON.parse(String(asked.mock.lastCall![1].body))).toEqual({ expiresIn: 300 });
    answer({ signedURL: `/object/sign/message-files/${PATH}?token=t` });
    expect(new URL(await store().signRead(PATH, 300, { name: "scan.png", mime: "image/png", inline: true })).searchParams.has("download")).toBe(false);
  });

  it("says what arrived, by its size and type, or that nothing did", async () => {
    answer({ id: "x", size: 1200, content_type: "Image/PNG; charset=binary" });
    expect(await store().arrived(PATH)).toEqual({ size: 1200, mime: "image/png" });
    answer({ id: "x" });
    expect(await store().arrived(PATH)).toEqual({ size: null, mime: null });
    answer({ statusCode: "404", error: "not_found", message: "Object not found" }, 400);
    expect(await store().arrived(PATH)).toBeNull();
  });

  it("a removal that's refused, or takes too long, is an error", async () => {
    answer([]);
    await store().remove([PATH, OTHER]);
    expect(asked.mock.lastCall![1].method).toBe("DELETE");
    expect(JSON.parse(String(asked.mock.lastCall![1].body))).toEqual({ prefixes: [PATH, OTHER] });
    answer({ message: "no" }, 500);
    await expect(store().remove([PATH])).rejects.toThrow("Couldn't remove files.");
    vi.useFakeTimers();
    asked.mockReturnValueOnce(new Promise(() => {}));
    const late = expect(store().remove([PATH])).rejects.toThrow("Removing files took too long.");
    await vi.advanceTimersByTimeAsync(5_000);
    await late;
  });

  it("asks for nothing at any other path", async () => {
    const bad = `${WS}/${CHANNEL}/../x`;
    for (const go of [() => store().signUpload(bad), () => store().signRead(bad, 60, docx), () => store().arrived(bad), () => store().remove([PATH, bad])])
      await expect(go()).rejects.toThrow("Not a message file path.");
    expect(asked).not.toHaveBeenCalled();
  });

  it("is off without the server's key", () => {
    expect(messageFileStore({ ...env, SUPABASE_SECRET_KEY: undefined })).toBeNull();
  });
});

describe("on this computer", () => {
  const env = { NODE_ENV: "test", SPECTOR_DATA_DIR: mkdtempSync(join(tmpdir(), "spector-message-files-")) };
  const store = messageFileStore(env)!;
  const link = async (made: Promise<string>) => new URL(await made, "http://localhost");

  it("a signed link is good for its own file, use and name only", async () => {
    const put = await link(store.signUpload(PATH));
    expect(put.pathname).toBe(`/api/messages/files/storage/${PATH}`);
    expect(await localLinkValid(env, "put", PATH, put)).toBe(true);
    expect(await localLinkValid(env, "get", PATH, put)).toBe(false);
    expect(await localLinkValid(env, "put", OTHER, put)).toBe(false);
    const get = await link(store.signRead(PATH, 60, docx));
    expect(await localLinkValid(env, "get", PATH, get)).toBe(true);
    for (const [name, value] of [["type", "text/html"], ["inline", "1"], ["name", "other.docx"], ["expires", "999999999999"], ["sig", ""]] as const) {
      const changed = new URL(get);
      changed.searchParams.set(name, value);
      expect(await localLinkValid(env, "get", PATH, changed), name).toBe(false);
    }
  });

  it("an expired link is refused", async () => {
    expect(await localLinkValid(env, "get", PATH, await link(store.signRead(PATH, -1, docx)))).toBe(false);
  });

  it("knows a file that arrived, until it's removed", async () => {
    expect(await store.arrived(PATH)).toBeNull();
    await mkdir(dirname(localFile(env, PATH)), { recursive: true });
    await writeFile(localFile(env, PATH), "twelve bytes");
    expect(await store.arrived(PATH)).toEqual({ size: 12, mime: null });
    await store.remove([PATH, OTHER]);
    expect(await store.arrived(PATH)).toBeNull();
  });
});
