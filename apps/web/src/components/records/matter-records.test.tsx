// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { WORD_FILE } from "@/lib/record-files";

/** Adding records to a matter: what each kind of file is filed and sent as, and what's said of one that can't be. */

const listMatterRecords = vi.fn();
const fileMatterRecord = vi.fn();
const startMatterRecord = vi.fn();
const readMatterRecordAgain = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => "/matters/m1" }));
vi.mock("@/app/(paper)/(app)/matters/[id]/records/actions", () => ({
  listMatterRecords: (...a: unknown[]) => listMatterRecords(...a),
  fileMatterRecord: (...a: unknown[]) => fileMatterRecord(...a),
  startMatterRecord: (...a: unknown[]) => startMatterRecord(...a),
  removeMatterRecord: vi.fn(),
  restoreMatterRecord: vi.fn(),
  readMatterRecordAgain: (...a: unknown[]) => readMatterRecordAgain(...a),
}));
vi.mock("./records-review", () => ({ RecordsReview: () => null }));

const { MatterRecords } = await import("./matter-records");

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
let root: Root | undefined;
let puts: { url: string; type: string | undefined }[];
beforeEach(() => {
  puts = [];
  listMatterRecords.mockResolvedValue([]);
  fileMatterRecord.mockResolvedValue({ ok: true, id: "r1", uploadUrl: "https://storage.example/put" });
  startMatterRecord.mockResolvedValue({ ok: true });
  readMatterRecordAgain.mockResolvedValue({ ok: true });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      puts.push({ url, type: (init.headers as Record<string, string>)["content-type"] });
      return new Response(null, { status: 200 });
    }),
  );
});
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

async function show(over: Partial<Parameters<typeof MatterRecords>[0]> = {}) {
  const host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root!.render(<MatterRecords matterId="m1" access="open" aiDeclined={false} readOnly={false} timeZone="America/New_York" {...over} />));
  return host;
}
const button = (name: RegExp) => [...document.querySelectorAll("button")].find((b) => name.test(b.textContent ?? ""));
const press = (name: RegExp) => act(async () => button(name)!.click());
const ROW = { id: "a", name: "ER visit.pdf", type: "application/pdf", bytes: 2048, status: "ready", failure: null, pageCount: 3, pagesText: 1, pagesOcr: 0, pagesFlagged: 2, pagesUnread: 0, createdAt: "2026-03-05T10:00:00Z", uploadedByName: "Dana Hale", removedAt: null };

/** jsdom's files have no arrayBuffer of their own. */
function file(name: string, start: number[], type = ""): File {
  const bytes = new Uint8Array([...start, 1, 2, 3]);
  const made = new File([bytes], name, { type });
  const whole = async () => bytes.buffer;
  return Object.assign(made, { arrayBuffer: whole, slice: () => ({ arrayBuffer: whole }) }) as unknown as File;
}

async function add(host: HTMLElement, ...files: File[]) {
  const input = host.querySelector<HTMLInputElement>("input[type=file]")!;
  Object.defineProperty(input, "files", { value: files, configurable: true });
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 30));
  });
}

describe("adding records", () => {
  it("files a PDF, a Word file and a photo as what each is, and sends it as that", async () => {
    const host = await show();
    expect(host.textContent).toContain("Drop records here: PDFs, Word files or photos, up to 200 MB each.");
    expect(host.querySelector("input[type=file]")!.getAttribute("aria-label")).toBe("Choose records to add");
    await add(
      host,
      file("ER visit.pdf", [0x25, 0x50, 0x44, 0x46, 0x2d]),
      file("Lease.docx", [0x50, 0x4b, 0x03, 0x04]),
      // What it says it is counts for nothing.
      file("fence.pdf", [0xff, 0xd8, 0xff], "application/pdf"),
    );
    expect(new Set(fileMatterRecord.mock.calls.map(([matter, f]) => [matter, f.name, f.type, f.bytes].join(" ")))).toEqual(
      new Set(["m1 ER visit.pdf application/pdf 8", `m1 Lease.docx ${WORD_FILE} 7`, "m1 fence.pdf image/jpeg 6"]),
    );
    expect(fileMatterRecord.mock.calls[0]![1].sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(puts.map((p) => p.type).sort()).toEqual(["application/pdf", WORD_FILE, "image/jpeg"].sort());
    expect(startMatterRecord).toHaveBeenCalledTimes(3);
  });

  it("says what to do with a file it can't take, and files nothing", async () => {
    const host = await show();
    await add(host, file("Lease.docx", [0xd0, 0xcf, 0x11, 0xe0]), file("IMG_2041.HEIC", [0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63]), new File([], "empty.pdf"));
    expect(host.textContent).toContain("This Word file has a password. Remove it in Word, then add the file again.");
    expect(host.textContent).toContain("This photo is in Apple's HEIC format. Save it as a JPEG, then add that.");
    expect(host.textContent).toContain("This file is empty.");
    expect(fileMatterRecord).not.toHaveBeenCalled();
  });

  it("lists each record with what it is", async () => {
    const row = { bytes: 2048, status: "ready", failure: null, pageCount: 1, pagesText: 1, pagesOcr: 0, pagesFlagged: 0, createdAt: "2026-03-05T10:00:00Z", uploadedByName: "Dana Hale", removedAt: null };
    listMatterRecords.mockResolvedValue([
      { ...row, id: "a", name: "Lease.docx", type: WORD_FILE },
      { ...row, id: "b", name: "fax", type: "image/tiff" },
    ]);
    const host = await show();
    expect([...host.querySelectorAll("tbody tr")].map((tr) => tr.querySelector("td")!.textContent)).toEqual(["Lease.docxWord file · 2 KB", "faxScan · 2 KB"]);
  });
});

describe("what Spector keeps, and who can open it", () => {
  const notice = (host: HTMLElement) => host.querySelector("details")!;

  it("is open before a matter's first record, and a line to open after", async () => {
    const host = await show();
    expect(notice(host).open).toBe(true);
    expect(notice(host).textContent).toContain("neither removing a record nor closing the matter deletes it");
    act(() => root!.unmount());
    listMatterRecords.mockResolvedValue([ROW]);
    expect(notice(await show()).open).toBe(false);
  });

  it("says who, by who can open this matter", async () => {
    for (const [access, who] of [
      ["open", "Everyone at the firm"],
      ["team", "This matter's team, the firm's owners and admins, and anyone covering the matter or given access to it."],
      ["walled", "Only this matter's team. No one else at the firm, admins included."],
    ] as const) {
      expect(notice(await show({ access })).textContent).toContain(who);
      act(() => root!.unmount());
      document.body.innerHTML = "";
    }
  });

  it("says a scan is read by AI, or that it isn't for a client who declined; and isn't there for somebody who can't add one", async () => {
    expect(notice(await show()).textContent).toContain("An AI model reads scanned pages and photos");
    act(() => root!.unmount());
    document.body.innerHTML = "";
    const declined = notice(await show({ aiDeclined: true })).textContent;
    expect(declined).toContain("scanned pages and photos are kept but not read");
    expect(declined).not.toContain("An AI model reads");
    act(() => root!.unmount());
    document.body.innerHTML = "";
    expect((await show({ readOnly: true })).querySelector("details")).toBeNull();
  });
});

describe("reading a record again", () => {
  const FAILED = { ...ROW, status: "failed", failure: "Spector couldn't finish reading this record.", pageCount: null };

  it("says a scanned page is a paid reading before it starts, and starts nothing until that's agreed to", async () => {
    listMatterRecords.mockResolvedValue([FAILED]);
    const host = await show();
    expect(host.textContent).toContain(FAILED.failure);
    await press(/^Try again to read ER visit/);
    expect(document.querySelector("[role=dialog]")!.textContent).toContain("Each scanned page is a paid reading.");
    expect(readMatterRecordAgain).not.toHaveBeenCalled();
    await press(/^Cancel$/);
    expect(readMatterRecordAgain).not.toHaveBeenCalled();
    await press(/^Try again to read ER visit/);
    await press(/^Try again$/);
    expect(readMatterRecordAgain).toHaveBeenCalledExactlyOnceWith("a");
    expect(document.querySelector("[role=dialog]")).toBeNull();
    expect(host.textContent).toContain("Spector is reading ER visit.pdf again.");
  });

  it("starts at once for a Word file, which no AI reads, and says what went wrong", async () => {
    listMatterRecords.mockResolvedValue([{ ...FAILED, type: WORD_FILE, name: "Lease.docx" }]);
    readMatterRecordAgain.mockResolvedValue({ ok: false, message: "This record was removed, or you no longer have access to it." });
    const host = await show();
    await press(/^Try again to read Lease/);
    expect(readMatterRecordAgain).toHaveBeenCalledExactlyOnceWith("a");
    expect(host.querySelector("[role=alert]")!.textContent).toBe("This record was removed, or you no longer have access to it.");
  });

  it("isn't offered where it can't help, or to somebody who only looks", async () => {
    listMatterRecords.mockResolvedValue([{ ...FAILED, failure: "The file is not a readable PDF." }]);
    const host = await show();
    expect(host.textContent).toContain("The file is not a readable PDF.");
    expect(button(/Try again/)).toBeUndefined();
    act(() => root!.unmount());
    listMatterRecords.mockResolvedValue([FAILED, { ...ROW, id: "b", pagesUnread: 2 }]);
    await show({ readOnly: true });
    expect(button(/Try again|Read 2 pages/)).toBeUndefined();
  });

  it("offers the pages left unread for the client's choice, and says why they were", async () => {
    listMatterRecords.mockResolvedValue([{ ...ROW, pagesUnread: 2, failure: "Spector couldn't read the pages that were left." }]);
    const host = await show();
    expect(host.textContent).toContain("2 pages not read while the client declined AI use");
    expect(host.textContent).toContain("Spector couldn't read the pages that were left.");
    await press(/^Read 2 pages of ER visit/);
    const dialog = document.querySelector("[role=dialog]")!.textContent;
    expect(dialog).toContain("These pages weren't read because the client had declined AI use.");
    expect(dialog).toContain("Each page is a paid reading.");
    expect(dialog).toContain("Until it's done, search, chat and reviews leave this record out.");
    await press(/^Read 2 pages$/);
    expect(readMatterRecordAgain).toHaveBeenCalledExactlyOnceWith("a");
  });
});
