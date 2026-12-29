// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { PhotoPage } from "@/lib/photo-pdf";
import type { PortalFirm } from "@/server/portal/client";
import type { Looked, PortalFile, PortalRequest } from "@/server/portal/requests";
import { ANSWER_COPY, NOTHING_SENT, type AnswerState } from "./forms";
import { TROUBLE } from "./upload";

const sendAnswer = vi.fn<(prev: AnswerState, form: FormData) => Promise<AnswerState>>();
vi.mock("@/app/(paper)/(portal)/portal/[address]/actions", () => ({ sendAnswer, signOut: vi.fn() }));
vi.mock("@/lib/brand-fonts", () => ({ BRAND_FONT_VARIABLES: "" }));
// A photo is its name here; the page it makes, and the file they make together, say which went in.
vi.mock("@/lib/photo-pdf", () => ({
  photoPage: async (f: File): Promise<PhotoPage | null> => (f.name.startsWith("broken") ? null : ({ jpeg: new TextEncoder().encode(f.name), width: 3, height: 4 } as PhotoPage)),
  photoPdf: (pages: PhotoPage[]) => new File([pages.map((p) => new TextDecoder().decode(p.jpeg)).join("+")], "photos"),
}));

const { PortalRequestView, NothingHere } = await import("./portal-request");

// An invented firm.
const FIRM: PortalFirm = {
  firm: "Fenwick & Doyle",
  color: "#0f766e",
  font: "inter",
  footer: "12 Mill Lane",
  privacy_url: null,
  logo: null,
  logo_on_brand: null,
  time_zone: "America/New_York",
};
const ASKED: PortalRequest = {
  email: "ada@example.com",
  id: "0b9c6a52-6f0e-4c1d-9a53-2f6f1f8f7a01",
  wants: "file",
  what: "Pay stubs",
  example: "One for each time you were paid.",
  from: "2026-01-01",
  to: "2026-03-31",
  state: "theirs",
  // Midnight in New York: open through January 8.
  open_until: "2027-01-09T05:00:00Z",
  open: true,
  asked_at: "2026-12-25T15:00:00Z",
  matter: "Pier lease",
  notes: [],
  files: [],
};
const file = (over: Partial<PortalFile> = {}): PortalFile => ({ id: "f1", name: "January.pdf", pages: 2, state: "ready", checks: [], covers: null, sent_at: null, ...over });
const note = (kind: PortalRequest["notes"][number]["kind"], body: string | null = null, at = "2026-12-26T15:00:00Z") => ({ kind, body, at });

/** The server and storage, by hand: files get places u1, u2…; `looked` is what's found in the next one. */
let calls: string[];
/** How many of them haven't been answered yet. */
let unanswered: number;
let place: { ok: false; why: string } | { ok: true; id: string; looked: Looked } | null;
let looked: Looked | { ok: false; why: string };
let offline: boolean;
/** What asking for one to be taken out gets. */
let out: boolean;
let puts: FakePut[];
/** Each waits to be told it arrived, unless `through` is set. */
let through: boolean;
class FakePut {
  upload: { onprogress?: (e: { lengthComputable: boolean; loaded: number; total: number }) => void } = {};
  status = 0;
  responseText = "";
  onload?: () => void;
  onerror?: () => void;
  onabort?: () => void;
  body = "";
  /** Sent, and nothing has been heard back. */
  waiting = false;
  open() {}
  setRequestHeader() {}
  send(body: Blob) {
    puts.push(this);
    this.waiting = true;
    void body.text().then((t) => {
      this.body = t;
    });
    if (through) this.arrive();
  }
  abort() {
    this.waiting = false;
    this.onabort?.();
  }
  fail() {
    this.waiting = false;
    this.onerror?.();
  }
  arrive(status = 200) {
    this.waiting = false;
    this.status = status;
    this.onload?.();
  }
}

let root: Root;
let host: HTMLDivElement;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  calls = [];
  unanswered = 0;
  puts = [];
  place = null;
  looked = { pages: 1, checks: [] };
  offline = false;
  out = true;
  through = true;
  let n = 0;
  vi.stubGlobal("XMLHttpRequest", FakePut);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push(`${init.method} ${url.replace("/portal/fenwick-doyle/", "").replace(ASKED.id, "it")}`);
      unanswered++;
      try {
        if (offline) throw new TypeError("Failed to fetch");
        if (url.endsWith("/files")) return Response.json(place ?? { ok: true, id: `u${++n}`, uploadUrl: "https://storage.example/put" });
        return Response.json(init.method === "DELETE" ? { ok: out } : "ok" in looked ? looked : { ok: true, ...looked });
      } finally {
        unanswered--;
      }
    }),
  );
  let src = 0;
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => `blob:${++src}`, revokeObjectURL: () => {} }));
  sendAnswer.mockResolvedValue(NOTHING_SENT);
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  sendAnswer.mockReset();
  vi.unstubAllGlobals();
});

const show = (over: Partial<PortalRequest> = {}, say: "none" | null = null) => act(() => root.render(<PortalRequestView address="fenwick-doyle" firm={FIRM} request={{ ...ASKED, ...over }} say={say} now="2026-12-27T15:00:00Z" />));
const buttons = (scope: ParentNode = host) => [...scope.querySelectorAll("button")].map((b) => b.getAttribute("aria-label") ?? b.textContent!.trim());
const button = (name: string) => [...host.querySelectorAll("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent!.trim()) === name)!;
const turn = () => act(async () => void (await new Promise((r) => setTimeout(r, 5))));
/** The files whose rows say they're on their way. */
const moving = () => [...host.querySelectorAll("[aria-labelledby=files] li")].filter((li) => /Getting it ready…|Adding it…|Checking it…/.test(li.textContent!)).length;
/**
 * Until everything asked is answered and no file is on its way, but for those the test holds: two are sent at a time,
 * and the rest wait in line. An upload goes through several awaited steps, and on a slow machine one turn of the loop
 * isn't always enough for them. One left behind would go on in the next test, and take its first place (seen on CI,
 * 2026-12-28 and 29).
 */
async function settle() {
  const busy = () => unanswered > 0 || puts.filter((p) => p.waiting).length < Math.min(2, moving());
  await turn();
  for (let i = 0; i < 200 && busy(); i++) await turn();
}
/** Waits until what is shown says `text`, then checks it does. */
async function shows(read: () => string, text: string) {
  for (let i = 0; i < 200 && !read().includes(text); i++) await settle();
  expect(read()).toContain(text);
}
/** The last upload's body, once it is this: a slow machine can still be building the file when a press returns. */
async function lastPut(body: string) {
  for (let i = 0; i < 200 && puts.at(-1)?.body !== body; i++) await settle();
}
const press = async (name: string) => {
  await act(async () => button(name).click());
  await settle();
};
const choose = async (...names: string[]) => {
  const input = host.querySelector<HTMLInputElement>("input[type=file]")!;
  Object.defineProperty(input, "files", { configurable: true, value: names.map((n) => new File([n], n, { type: n.endsWith(".pdf") ? "application/pdf" : n.endsWith(".jpg") ? "image/jpeg" : "" })) });
  Object.defineProperty(input, "value", { configurable: true, writable: true, value: "" });
  await act(async () => void input.dispatchEvent(new Event("change", { bubbles: true })));
  await settle();
};
const rows = () => [...host.querySelectorAll("[aria-labelledby=files] li")].filter((li) => li.querySelector("p"));
const row = (i = 0) => rows()[i]!.textContent!;
const words = (label: string) => {
  const l = [...host.querySelectorAll("label")].find((x) => x.textContent!.startsWith(label))!;
  return document.getElementById(l.htmlFor) as HTMLTextAreaElement;
};
const write = (label: string, value: string) => act(() => void (words(label).value = value));
const sent = () => Object.fromEntries([...sendAnswer.mock.calls.at(-1)![1]].map(([k, v]) => [k, String(v)]));

describe("one thing the firm asked for", () => {
  it("says what, by when and what a good one shows, with one thing to do", () => {
    show();
    expect(host.querySelector("h1")!.textContent).toBe("Pay stubs");
    expect(host.textContent).toContain("Open until Jan 8, 2027Pay stubsPier lease");
    expect([...host.querySelectorAll("dt, dd")].map((el) => el.textContent)).toEqual([
      "Dates it should cover",
      "January 1 to March 31, 2026",
      "What it should show",
      "One for each time you were paid.",
    ]);
    expect(buttons(host.querySelector("[aria-labelledby=files]")!)).toEqual(["Add a photo or PDF"]);
    expect([...host.querySelectorAll("summary")].map((s) => s.textContent)).toEqual(["I don't have it", "I need help"]);
  });

  it("takes PDFs, one file each, and says when they're ready to send", async () => {
    show();
    await choose("January.pdf", "February.pdf");
    expect([...calls].sort()).toEqual(["POST files/u1", "POST files/u2", "POST requests/it/files", "POST requests/it/files"]);
    expect([row(0), row(1)]).toEqual([expect.stringContaining("January.pdf1 page · Not sent yet"), expect.stringContaining("February.pdf1 page · Not sent yet")]);
    expect(host.querySelector("[aria-labelledby=files] [role=status]")!.textContent).toMatch(/^(January|February)\.pdf is ready to send\.$/);
    write("Anything they should know?", "March is on its way.");
    await press("Send to Fenwick & Doyle");
    expect(sent()).toEqual({ address: "fenwick-doyle", to: ASKED.id, kind: "files", words: "March is on its way." });
  });

  it("puts photos taken together in one file, named for what was asked, and adds a page to it without the rest", async () => {
    show();
    await choose("IMG_1.jpg", "IMG_2.jpg");
    expect(row()).toContain("Pay stubs.pdf");
    expect(puts.map((p) => p.body)).toEqual(["IMG_1.jpg+IMG_2.jpg"]);
    expect([...host.querySelectorAll("img")].map((i) => i.alt)).toEqual(["Page 1", "Page 2"]);
    await press("Add a page");
    await choose("IMG_3.jpg");
    await lastPut("IMG_1.jpg+IMG_2.jpg+IMG_3.jpg");
    expect(puts.at(-1)!.body).toBe("IMG_1.jpg+IMG_2.jpg+IMG_3.jpg");
    // The new one is there before the old one goes.
    expect(calls.slice(2)).toEqual(["POST requests/it/files", "POST files/u2", "DELETE files/u1"]);
    await press("Remove page 1");
    await lastPut("IMG_2.jpg+IMG_3.jpg");
    expect(puts.at(-1)!.body).toBe("IMG_2.jpg+IMG_3.jpg");
    expect(rows()).toHaveLength(1);
    // Another set of photos is another file.
    await press("Add another photo or PDF");
    await choose("IMG_4.jpg");
    expect(row(1)).toContain("Pay stubs 2.pdf");
  });

  it("says which page can't be read, and takes that one again", async () => {
    looked = { pages: 2, checks: [{ kind: "hard_to_read", pages: [2] }] };
    show();
    await choose("IMG_1.jpg", "IMG_2.jpg");
    expect(row()).toContain("Page 2 looks too blurred, dark or faint to read.");
    looked = { pages: 2, checks: [] };
    await press("Take page 2 again");
    await choose("IMG_3.jpg");
    await lastPut("IMG_1.jpg+IMG_3.jpg");
    expect(puts.at(-1)!.body).toBe("IMG_1.jpg+IMG_3.jpg");
    expect(row()).not.toContain("too blurred");
  });

  it("takes a file that couldn't be looked at, and says how many pages only when it knows", async () => {
    looked = { pages: null, checks: [{ kind: "unchecked" }] };
    show();
    await choose("IMG_1.jpg", "IMG_2.jpg");
    await choose("January.pdf");
    expect([row(0), row(1)]).toEqual([expect.stringContaining("Pay stubs.pdf2 pages · Not sent yet"), expect.stringContaining("January.pdfNot sent yet")]);
    // Nothing is said of a check that didn't happen; the dates are asked, as nobody read them.
    expect(row(1)).toContain("Does it cover January 1 to March 31, 2026?");
    expect(host.textContent).not.toContain("couldn't be checked");
    looked = { ok: false, why: "unavailable" };
    await choose("February.pdf");
    expect(row(2)).toContain(TROUBLE.unavailable);
    looked = { pages: 3, checks: [] };
    await press("Try again");
    expect(row(2)).toContain("3 pages · Not sent yet");
  });

  it("asks whether a file covers the dates when it doesn't say so itself, and never waits for the answer", async () => {
    looked = { pages: 1, checks: [{ kind: "other_dates", latest: "2025-12-31" }] };
    show();
    await choose("January.pdf");
    expect(row()).toContain("None of the dates in it are from January 1 to March 31, 2026. The latest is December 31, 2025.");
    expect(row()).toContain("Does it cover January 1 to March 31, 2026?");
    await press("Send to Fenwick & Doyle");
    expect(sent()).not.toHaveProperty("covers:u1");
    await act(async () => host.querySelector<HTMLInputElement>("input[type=radio][value=part]")!.click());
    await press("Send to Fenwick & Doyle");
    expect(sent()).toMatchObject({ "covers:u1": "part" });
  });

  it("holds what's there while a file is on its way, and a file on its way can be taken out", async () => {
    through = false;
    show();
    await choose("January.pdf");
    act(() => puts[0]!.upload.onprogress!({ lengthComputable: true, loaded: 45, total: 100 }));
    expect(row()).toContain("Adding it… 45%");
    expect(host.querySelector("[role=progressbar]")!.getAttribute("aria-valuenow")).toBe("45");
    await press("Send to Fenwick & Doyle");
    expect(sendAnswer).not.toHaveBeenCalled();
    expect(host.querySelector("[role=alert]")!.textContent).toBe(ANSWER_COPY.busy);
    const leaving = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(leaving);
    expect(leaving.defaultPrevented).toBe(true);
    await press("Remove January.pdf");
    expect([rows().length, calls.at(-1)]).toEqual([0, "DELETE files/u1"]);
  });

  it("tries again from where it stopped when it doesn't get through", async () => {
    through = false;
    show();
    await choose("January.pdf");
    await act(async () => puts[0]!.fail());
    await shows(row, TROUBLE.offline);
    await press("Send to Fenwick & Doyle");
    expect(host.querySelector("[role=alert]")!.textContent).toBe(ANSWER_COPY.stuck);
    through = true;
    await press("Try again");
    await shows(row, "1 page · Not sent yet");
    // Arrived before, and only the answer was lost: storage has it already.
    through = false;
    await choose("February.pdf");
    await act(async () => puts.at(-1)!.arrive(409));
    await settle();
    await shows(() => row(1), "1 page · Not sent yet");
  });

  it("tries again when only what was found didn't get back: it's there, and the same file isn't a second one", async () => {
    show();
    vi.spyOn(console, "error").mockImplementation(() => {});
    through = false;
    await choose("January.pdf");
    // It arrives, and the connection goes as it's looked at.
    offline = true;
    await act(async () => puts[0]!.arrive());
    await settle();
    await shows(row, TROUBLE.offline);
    offline = false;
    place = { ok: true, id: "u1", looked: { pages: 1, checks: [] } };
    await press("Try again");
    expect(rows()).toHaveLength(1);
    await shows(row, "January.pdf1 page · Not sent yet");
    expect(puts).toHaveLength(1);
    // Chosen again, that one is the same.
    await choose("January.pdf");
    await shows(() => row(1), TROUBLE.copy);
    await press("Remove January.pdf");
    expect(calls.at(-1)).toBe("DELETE files/u1");
  });

  it("keeps a file where it was when a page that didn't get there is taken off again", async () => {
    show();
    vi.spyOn(console, "error").mockImplementation(() => {});
    await choose("IMG_1.jpg");
    offline = true;
    await press("Add a page");
    await choose("IMG_2.jpg");
    expect(row()).toContain(TROUBLE.offline);
    offline = false;
    place = { ok: true, id: "u1", looked: { pages: 1, checks: [] } };
    await press("Remove page 2");
    expect(row()).toContain("1 page · Not sent yet");
    expect(calls.filter((c) => c.startsWith("DELETE"))).toEqual([]);
    await press("Send to Fenwick & Doyle");
    expect(sendAnswer).toHaveBeenCalledTimes(1);
  });

  it("sends two files at a time, which is what the server looks at at once, and none that was taken out in line", async () => {
    through = false;
    show();
    await choose("1.pdf", "2.pdf", "3.pdf", "4.pdf");
    expect(puts).toHaveLength(2);
    expect([row(2), row(3)]).toEqual([expect.stringContaining("Getting it ready…"), expect.stringContaining("Getting it ready…")]);
    await press("Remove 3.pdf");
    await act(async () => puts[0]!.arrive());
    await settle();
    expect(puts).toHaveLength(3);
    await act(async () => puts.slice(1).forEach((p) => p.arrive()));
    await settle();
    expect(rows().map((_, i) => row(i))).toEqual([1, 2, 4].map((n) => expect.stringContaining(`${n}.pdf1 page · Not sent yet`)));
  });

  it("says why something can't be added, and lets it go", async () => {
    show();
    await choose("letter.docx", "broken.jpg");
    expect([row(0), row(1)]).toEqual([expect.stringContaining(TROUBLE.kind), expect.stringContaining(TROUBLE.photo)]);
    expect(calls).toEqual([]);
    await press("Remove letter.docx");
    await press("Remove broken.jpg");
    place = { ok: false, why: "copy" };
    await choose("January.pdf");
    expect(row()).toContain(TROUBLE.copy);
    expect(buttons()).not.toContain("Try again");
    await press("Remove January.pdf");
    place = null;
    looked = { ok: false, why: "unreadable" };
    await choose("locked.pdf");
    expect(row()).toContain("save a copy without one");
    await press("Remove locked.pdf");
    expect(calls.filter((c) => c.startsWith("DELETE"))).toEqual([]);
    // Nothing here to send.
    expect(buttons()).not.toContain("Send to Fenwick & Doyle");
  });

  it("says when a file couldn't be taken out, since it would go with the rest", async () => {
    show({ files: [file()] });
    offline = true;
    vi.spyOn(console, "error").mockImplementation(() => {});
    await press("Remove January.pdf");
    expect(row()).toContain(TROUBLE.kept);
    offline = false;
    await press("Remove January.pdf");
    expect(rows()).toHaveLength(0);
  });

  it("says when one can't come out any more, sent from another tab meanwhile", async () => {
    show({ files: [file()] });
    out = false;
    await press("Remove January.pdf");
    expect(row()).toContain(TROUBLE.stays);
    expect(host.querySelector("[aria-labelledby=files] [role=status]")!.textContent).toBe("");
  });

  it("has what was started on another day: a file that's there, and one that never arrived", async () => {
    show({ files: [file(), file({ id: "f2", name: "February.pdf", state: "waiting", pages: null })] });
    expect([row(0), row(1)]).toEqual([expect.stringContaining("2 pages · Not sent yet"), expect.stringContaining("It didn't finish arriving. Add it again, or remove it.")]);
    await press("Send to Fenwick & Doyle");
    expect(sendAnswer).not.toHaveBeenCalled();
    await press("Remove February.pdf");
    await press("Send to Fenwick & Doyle");
    expect(sent()).toMatchObject({ kind: "files" });
  });
});

describe("what became of it", () => {
  const SENT = file({ sent_at: "2026-12-26T15:00:00Z" });

  it("is with the firm, where the keyboard lands, and takes another file", async () => {
    show();
    await choose("January.pdf");
    show({ state: "sent", notes: [note("files", "The last one is on its way.")], files: [file({ id: "u1", sent_at: "2026-12-26T15:00:00Z" })] });
    const outcome = host.querySelector("[aria-labelledby=outcome]")!;
    expect(outcome.textContent).toBe("Sent to Fenwick & DoyleThe last one is on its way.Dec 26 · They'll look at it. If anything's missing, you'll see it here.Go to your portal");
    expect(document.activeElement).toBe(outcome);
    expect(row()).toContain("2 pages · Sent Dec 26");
    // What a good one shows is for whoever still has one to send.
    expect(host.querySelector("dl")).toBeNull();
    // What's with the firm isn't taken back; there's nothing to send until there's more.
    expect(buttons(host.querySelector("[aria-labelledby=files]")!)).toEqual(["Add another photo or PDF"]);
    expect(host.querySelectorAll("summary")).toHaveLength(0);
    await choose("February.pdf");
    expect(buttons()).toContain("Send to Fenwick & Doyle");
  });

  it("comes back with a reason: one file can change, or stay with word of why", async () => {
    show({ state: "theirs", notes: [note("files"), note("sent_back", "February is too dark to read.")], files: [SENT] });
    expect(host.querySelector("[aria-labelledby=outcome]")!.textContent).toContain("Fenwick & Doyle sent this backFebruary is too dark to read.");
    expect(buttons()).toContain("Remove January.pdf");
    await press("Send to Fenwick & Doyle");
    expect(host.querySelector("[role=alert]")!.textContent).toBe(ANSWER_COPY.why);
    write("Right as it is?", "That's how it was printed.");
    await press("Send to Fenwick & Doyle");
    expect(sent()).toMatchObject({ kind: "files", words: "That's how it was printed." });
    expect(host.querySelector("details ol")!.textContent).toBe("You sent files · Dec 26");
  });

  it("opens for them to say they don't have it, when that's what they pressed on the way here", () => {
    show({}, "none");
    expect([...host.querySelectorAll("details")].map((d) => [d.querySelector("summary")!.textContent, d.open])).toEqual([
      ["I don't have it", true],
      ["I need help", false],
    ]);
  });

  it("can be that they don't have it, or want help, with what was typed kept when it doesn't go", async () => {
    show();
    write("Do you know who might have it?", "My old employer.");
    await press("Tell Fenwick & Doyle");
    expect(sent()).toMatchObject({ kind: "none", words: "My old employer." });
    sendAnswer.mockResolvedValue({ error: ANSWER_COPY.unavailable, words: "Which ones?" });
    write("What do you need help with?", "Which ones?");
    await press("Ask Fenwick & Doyle");
    expect(sent()).toMatchObject({ kind: "help", words: "Which ones?" });
    expect(host.querySelector("[role=alert]")!.textContent).toBe(ANSWER_COPY.unavailable);
    expect(words("What do you need help with?").value).toBe("Which ones?");
    show({ state: "none", notes: [note("none", "My old employer.")] });
    expect(host.querySelector("#outcome")!.textContent).toBe("You told Fenwick & Doyle you don't have it");
    expect([...host.querySelectorAll("summary")].map((s) => s.textContent)).toEqual(["I need help"]);
    expect(buttons()).toContain("Add a photo or PDF");
  });

  it("stays as it was when there's no connection, with what was typed and the photos in it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    show();
    await choose("IMG_1.jpg", "IMG_2.jpg");
    write("Anything they should know?", "March is on its way.");
    sendAnswer.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await press("Send to Fenwick & Doyle");
    expect(host.querySelector("[role=alert]")!.textContent).toBe(ANSWER_COPY.offline);
    expect(host.querySelectorAll("img")).toHaveLength(2);
    expect(words("Anything they should know?").value).toBe("March is on its way.");
    // And goes the next time.
    await press("Send to Fenwick & Doyle");
    expect(sent()).toMatchObject({ kind: "files", words: "March is on its way." });
    expect(host.querySelector("[role=alert]")).toBeNull();
  });

  it("is over once the firm accepts it", () => {
    show({ state: "accepted", open: false, notes: [note("files"), note("accepted")], files: [SENT] });
    expect(host.querySelector("#outcome")!.textContent).toBe("Fenwick & Doyle has what it needs");
    expect(host.textContent).not.toContain("Open until");
    expect(buttons()).toEqual([]);
  });
});

describe("a question", () => {
  it("takes an answer in words, and no files", async () => {
    show({ wants: "answer", what: "When did you start at Harbor?", example: null, from: null, to: null });
    expect(host.querySelector("input[type=file]")).toBeNull();
    expect([...host.querySelectorAll("summary")].map((s) => s.textContent)).toEqual(["I don't know", "I need help"]);
    write("Your answer", "March 2, 2024");
    await press("Send to Fenwick & Doyle");
    expect(sent()).toMatchObject({ kind: "answer", words: "March 2, 2024" });
    show({ wants: "answer", state: "sent", notes: [note("answer", "March 2, 2024")] });
    expect(host.querySelector("[aria-labelledby=outcome]")!.textContent).toContain("March 2, 2024");
    expect(buttons()).toEqual([]);
  });
});

it("says nothing about what isn't theirs", () => {
  act(() => root.render(<NothingHere address="fenwick-doyle" firm={FIRM} />));
  expect(host.querySelector("h1")!.textContent).toBe("This isn't open to you");
  expect(host.querySelector<HTMLAnchorElement>("a")!.getAttribute("href")).toBe("/portal/fenwick-doyle");
});
