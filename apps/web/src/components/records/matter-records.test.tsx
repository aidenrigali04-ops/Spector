// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { WORD_FILE } from "@/lib/record-files";

/** Adding records to a matter: what each kind of file is filed and sent as, and what's said of one that can't be. */

const listMatterRecords = vi.fn();
const fileMatterRecord = vi.fn();
const startMatterRecord = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => "/matters/m1" }));
vi.mock("@/app/(paper)/(app)/matters/[id]/records/actions", () => ({
  listMatterRecords: (...a: unknown[]) => listMatterRecords(...a),
  fileMatterRecord: (...a: unknown[]) => fileMatterRecord(...a),
  startMatterRecord: (...a: unknown[]) => startMatterRecord(...a),
  removeMatterRecord: vi.fn(),
  restoreMatterRecord: vi.fn(),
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

async function show() {
  const host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root!.render(<MatterRecords matterId="m1" readOnly={false} timeZone="America/New_York" />));
  return host;
}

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
