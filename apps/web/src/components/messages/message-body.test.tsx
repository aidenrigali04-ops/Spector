// @vitest-environment jsdom
import { composeMessage, type MentionPick, type MessageRecord } from "@spector/core/messages";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/server/messages/actions", () => ({ recordPreviews: vi.fn() }));
vi.mock("next/link", () => ({ default: ({ prefetch, ...p }: React.ComponentProps<"a"> & { prefetch?: boolean }) => <a data-prefetch={prefetch} {...p} /> }));
const openRecord = vi.fn();
vi.mock("@/components/shell/shell-context", () => ({ useShell: () => ({ openRecord }) }));
const { MessageBody } = await import("./message-body");
const { RecordCard } = await import("./record-previews");

const id = (n: number) => `5eed3000-0000-4000-8000-00000000000${n}`;
const HALE: MessageRecord = { kind: "matter", id: id(1), title: "Hale v. Ortiz" };
const HEARING: MessageRecord = { kind: "event", id: id(2), title: "Hale status hearing" };
const pick = ({ kind, id, title }: MessageRecord): MentionPick => ({ kind, id, label: title });

let root: Root;
const show = (node: React.ReactNode) => act(() => root.render(node));
const said = (text: string, picks: MentionPick[] = [], records: MessageRecord[] | null = null) =>
  show(<MessageBody body={composeMessage({ text, mentions: picks }).body} me="dana" channels={new Map([["bell-dispute", "c1"]])} records={records} />);
const links = () => [...document.querySelectorAll("a")];
/** Clicks a link. True when the browser is left to follow it. */
const click = (el: HTMLElement, more: MouseEventInit = {}) => {
  let left = false;
  // jsdom can't follow one: whether it would have is what matters.
  const watch = (e: Event) => ((left = !e.defaultPrevented), e.preventDefault());
  window.addEventListener("click", watch, { once: true });
  act(() => void el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ...more })));
  return left;
};

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.clearAllMocks();
});

describe("words that lead to an address", () => {
  it("are one link, whatever marks are in them, with nothing else to press inside", () => {
    said("see [the *marked* copy of #bell-dispute](https://example.com/a_(b)) today");
    expect(links()).toHaveLength(1);
    const [a] = links();
    expect(a!.textContent).toBe("the marked copy of #bell-dispute");
    expect(a!.getAttribute("href")).toBe("https://example.com/a_(b)");
    expect(a!.title).toBe("https://example.com/a_(b)");
    expect(a!.rel).toBe("noopener noreferrer");
    expect(a!.querySelector("strong")!.textContent).toBe("marked");
  });

  it("are only words when the address isn't one a browser should follow, whoever stored it", () => {
    const text = { type: "text", text: "the lease", marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }] };
    show(<MessageBody body={{ type: "doc", content: [{ type: "paragraph", content: [text] }] }} me="dana" />);
    expect(document.body.textContent).toBe("the lease");
    expect(links()).toEqual([]);
  });
});

describe("a record's chip", () => {
  it("says what the record is called now, and opens it beside the conversation", () => {
    said("Notes on @Hale v. Ortiz.", [pick(HALE)], [{ ...HALE, title: "Hale v. Ortiz Holdings" }]);
    const [chip] = links();
    expect(document.body.textContent).toBe("Notes on Matter: Hale v. Ortiz Holdings.");
    expect(click(chip!)).toBe(false);
    expect(openRecord).toHaveBeenCalledWith({ kind: "matter", id: HALE.id, label: "Hale v. Ortiz Holdings" });
  });

  it("is a link to the record's page, for a new tab", () => {
    said("@Hale v. Ortiz", [pick(HALE)], [HALE]);
    expect(links()[0]!.getAttribute("href")).toBe(`/matters/${HALE.id}`);
    expect(click(links()[0]!, { metaKey: true })).toBe(true);
    expect(openRecord).not.toHaveBeenCalled();
  });

  it("is a link's words when an address was put on it, and says as little to someone who can't open it", () => {
    said("[docket for @Hale v. Ortiz](https://court.example/x)", [pick(HALE)], [HALE]);
    expect(links().map((a) => [a.textContent, a.getAttribute("href")])).toEqual([["docket for Hale v. Ortiz", "https://court.example/x"]]);
    expect(click(links()[0]!)).toBe(true);
    said("[docket for @Hale v. Ortiz](https://court.example/x)", [pick(HALE)]);
    expect(links().map((a) => a.textContent)).toEqual(["docket for Matter not available"]);
  });

  it("leads to the client that one was merged into", () => {
    const FREIGHT: MessageRecord = { kind: "client", id: id(3), title: "Harbor Freight" };
    said("Call @Harbor Freight", [pick(FREIGHT)], [{ ...FREIGHT, title: "Harbor Freightways", mergedInto: id(4) }]);
    const [chip] = links();
    expect(chip!.getAttribute("href")).toBe(`/clients/${id(4)}`);
    click(chip!);
    expect(openRecord).toHaveBeenCalledWith({ kind: "client", id: id(4), label: "Harbor Freightways" });
  });

  it("leads to the calendar for an event", () => {
    said("before @Hale status hearing", [pick(HEARING)], [HEARING]);
    expect(links()[0]!.getAttribute("href")).toBe(`/messages/event/${HEARING.id}`);
    expect(click(links()[0]!)).toBe(true);
    expect(openRecord).not.toHaveBeenCalled();
  });

  it("names nothing to someone who can't open it: only what it is", () => {
    for (const records of [null, [HEARING]]) {
      said("Notes on @Hale v. Ortiz.", [pick(HALE)], records);
      expect(document.body.textContent).toBe("Notes on Matter not available.");
      expect(document.body.innerHTML).not.toContain(HALE.id);
      expect(links()).toEqual([]);
    }
  });
});

describe("a body Spector didn't make", () => {
  it("is drawn for what it is, and takes nothing else down with it", () => {
    const odd = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "See " }, { type: "record" }] }] };
    for (const [body, text] of [[odd, "See Record not available"], [{ type: "doc" }, ""]] as const) {
      show(<MessageBody body={body as never} me="dana" channels={new Map()} records={[HEARING]} />);
      expect(document.body.textContent).toBe(text);
    }
  });
});

describe("a record's card", () => {
  it("opens a document or a meeting beside the conversation, and an invoice on its page", () => {
    show(<RecordCard preview={{ kind: "document", href: `https://spector.example/docs/${id(3)}`, title: "Demand letter", detail: "HO-2026-003 · Hale v. Ortiz" }} />);
    expect(click(links()[0]!)).toBe(false);
    expect(openRecord).toHaveBeenCalledWith({ kind: "document", id: id(3), label: "Demand letter" });
    openRecord.mockClear();
    show(<RecordCard preview={{ kind: "meeting", href: `https://spector.example/meetings/${id(5)}`, title: "Deposition prep", detail: "Friday, December 18 · 10 – 10:45 AM" }} />);
    expect(links()[0]!.getAttribute("href")).toBe(`/meetings/${id(5)}`);
    expect(click(links()[0]!)).toBe(false);
    expect(openRecord).toHaveBeenCalledWith({ kind: "meeting", id: id(5), label: "Deposition prep" });
    show(<RecordCard preview={{ kind: "invoice", href: `/invoices/${id(4)}`, title: "Invoice HO-2026-0001", detail: null }} />);
    expect(document.body.textContent).toBe("Invoice HO-2026-0001Invoice");
    expect(click(links()[0]!)).toBe(true);
    expect(links()[0]!.getAttribute("href")).toBe(`/invoices/${id(4)}`);
  });
});
