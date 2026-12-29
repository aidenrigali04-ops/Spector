// @vitest-environment jsdom
import type { DocChange, DocFindings, DocRecordCheck, PassageLink, RecordPair } from "@spector/core/docs";
import { act, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "../ui";
import { AssistantPanel } from "./assistant-panel";

/* What Spector finds in a document, in its panel: asked for from three buttons, each line with its place in the text, and a date on its way to the calendar. */

type Props = ComponentProps<typeof AssistantPanel>;
const at = (index: number, text: string, label: string | null = null): PassageLink => ({ index, label, text });
const change = (n: number, over: Partial<DocChange>): DocChange => ({ n, label: null, before: "Rent is $900.", after: "Rent is $950.", at: at(n, "Rent is $950."), ...over });

const fetched = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const onGoTo = vi.fn<(link: PassageLink) => boolean>(() => true);
let root: Root;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  vi.clearAllMocks();
  fetched.mockReset();
  vi.stubGlobal("fetch", fetched);
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

const show = async (over: Partial<Props> = {}) =>
  act(async () =>
    root.render(
      <TooltipProvider>
        <AssistantPanel docId="d1" settle={async () => null} onRead={() => {}} onGoTo={onGoTo} findIn={{ title: "Dock lease", matterId: "m1", timeZone: "America/New_York" }} asked={1} modal={false} hidden={false} onClose={() => {}} {...over} />
      </TooltipProvider>,
    ),
  );
const comes = (findings: DocFindings | DocRecordCheck, notRead?: string[]) => fetched.mockResolvedValueOnce(Response.json({ findings, revision: 3, ...(notRead ? { notRead } : {}) }));
const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent) === name);
const click = (name: string) => act(async () => (button(name) ?? expect.fail(`no button “${name}”`)).click());
const panel = () => document.querySelector("aside")!.textContent!;
const sent = () => fetched.mock.calls.map(([url, init]) => [url, init.body ? (JSON.parse(init.body as string) as unknown) : null]);

describe("what Spector finds in a document", () => {
  it("isn't offered where it's off", async () => {
    await show({ findIn: null });
    expect(button("Defined terms")).toBeUndefined();
    expect(button("What changed")).toBeUndefined();
  });

  it("is its terms, with what's wrong with them first, each with its place", async () => {
    await show();
    comes({
      status: "terms",
      terms: [
        { term: "Tenant", meaning: "Bellhaven Marine", defined: [at(0, "This lease")], uses: 4, unsure: [] },
        { term: "Premises", meaning: "Unit 7", defined: [at(1, "The warehouse"), at(5, "The yard")], uses: 1, unsure: ["7"] },
        { term: "Storage Area", meaning: "The ground floor", defined: [at(2, "The ground floor")], uses: 0, unsure: [] },
      ],
      loose: [{ term: "Lessee", meant: "Tenant", used: [at(3, "Lessee shall")] }],
      dropped: 2,
    });
    await click("Defined terms");
    expect(sent()).toEqual([["/api/docs/d1/findings", { kind: "terms" }]]);
    const words = panel();
    for (const said of ["“Lessee” is used but not defined. It may stand for “Tenant”.", "“Premises” is defined twice.", "“Storage Area” is defined but never used.", "Tenant: Bellhaven Marine", "Used 4 times", "Used once", "Check against the text: 7", "2 more were left out: Spector couldn't find them where it said, or the list was full."]) expect(words).toContain(said);
    expect(words.indexOf("To check")).toBeLessThan(words.indexOf("Defined in the document"));
    await act(async () => [...document.querySelectorAll<HTMLButtonElement>("aside button")].find((b) => b.textContent!.includes("Lessee shall"))!.click());
    expect(onGoTo).toHaveBeenCalledWith(expect.objectContaining({ index: 3 }));
  });

  it("is its dates: a day to come goes to the calendar's own page, and one that's past or counted from something doesn't", async () => {
    await show();
    comes({
      status: "dates",
      dates: [
        { words: "March 1, 2020", what: "The term began.", date: "2020-03-01", from: at(0, "The term"), unsure: [] },
        { words: "by October 31, 2095", what: "Tenant must give notice.", date: "2095-10-31", from: at(1, "Lessee shall"), unsure: [] },
        { words: "within thirty days after the term ends", what: "Landlord must return the deposit.", date: null, from: at(2, "Landlord shall"), unsure: [] },
        { words: "March 10, 2095", what: "Rent starts.", date: null, suggested: true, from: at(3, "Rent starts"), unsure: [] },
      ],
      dropped: 0,
    });
    await click("Dates");
    const links = [...document.querySelectorAll<HTMLAnchorElement>("aside a")];
    expect(links.map((a) => a.getAttribute("aria-label"))).toEqual(["Add to calendar: by October 31, 2095 (opens a new tab)"]);
    expect(Object.fromEntries(new URL(links[0]!.href).searchParams)).toEqual({ kind: "deadline", allDay: "true", title: "Tenant must give notice", start: "2095-10-31", end: "2095-11-01", description: "From “Dock lease”: by October 31, 2095", matter: "m1" });
    expect(panel()).toContain("within thirty days after the term ends: Landlord must return the deposit.");
    expect(panel()).toContain("Only suggested");
    expect(panel()).not.toContain("left out");
  });

  it("puts a date on the calendar with only the way back to the document, when it's on no matter", async () => {
    await show({ findIn: { title: "Dock lease", matterId: null, timeZone: "America/New_York" } });
    comes({ status: "dates", dates: [{ words: "by October 31, 2095", what: "Tenant must give notice.", date: "2095-10-31", from: at(1, "Lessee shall"), unsure: [] }], dropped: 0 });
    await click("Dates");
    const { searchParams } = new URL(document.querySelector<HTMLAnchorElement>("aside a")!.href);
    expect(Object.fromEntries(searchParams)).toEqual({ kind: "deadline", allDay: "true", start: "2095-10-31", end: "2095-11-01", description: `From a document: ${location.origin}/docs/d1` });
  });

  it("is what changed since a version picked from the list, with what no point is about after it", async () => {
    await show();
    fetched.mockResolvedValueOnce(
      Response.json({ versions: [{ id: "v3", name: null, savedAt: "2026-12-29T10:00:00Z", authorName: "Dana Okafor" }, { id: "v2", name: "Sent to client", savedAt: "2026-12-28T10:00:00Z", authorName: "Dana Okafor" }] }),
    );
    await act(async () => void button("What changed")!.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Enter" })));
    const items = () => [...document.querySelectorAll<HTMLElement>("[role=menuitem]")];
    // The newest is the text as it is.
    expect(items().map((i) => i.textContent)).toEqual([expect.stringMatching(/^Sent to client.*Dana Okafor$/)]);
    comes({ status: "changes", points: [{ what: "The rent goes from $900 to $950.", changes: [change(1, {})], unsure: [] }], rest: [change(2, { before: "Pets are allowed.", after: null, at: null })] });
    await act(async () => items()[0]!.click());
    await act(async () => void (await new Promise((done) => setTimeout(done, 20))));
    expect(sent().at(-1)).toEqual(["/api/docs/d1/findings", { kind: "changes", version: "v2" }]);
    const words = panel();
    expect(words).toContain("What changed since Sent to client?");
    expect(words).toContain("The rent goes from $900 to $950.");
    expect(words.slice(words.indexOf("Also changed"))).toContain("Taken out: Pets are allowed.");

    // With no point about them, they're still there to see. A comparison too large says what to do.
    comes({ status: "changes", points: [], rest: [change(3, { before: "Rent is $950.", moved: true })] });
    await click("Dates");
    expect(panel()).toContain("ChangedMoved: Rent is $950.");
    comes({ status: "too_many" });
    await click("Dates");
    expect(panel()).toContain("More has changed since then than Spector can go through at once. Pick a later version.");
  });

  it("is the document against the records: what differs with both places, and what's the same behind a line", async () => {
    const pair = (n: number, over: Partial<RecordPair> = {}): RecordPair => ({
      kind: "amount",
      about: "The monthly rent",
      words: "$14,800",
      says: "$15,200.00",
      from: at(n, "Rent is $14,800 a month."),
      record: { kind: "agreement", title: "Letter of intent", of: "Matter 1 Dock lease", href: "/agreements/a1" },
      ...over,
    });
    const invoice = { kind: "invoice" as const, title: "Invoice 7", of: "Matter 1 Dock lease", href: "/invoices/i7" };
    await show();
    comes({ status: "compared", differ: [{ ...pair(1, { record: { kind: "agreement", title: "Letter of intent", of: "Matter 1 Dock lease", href: "/agreements/a1", mark: "Not signed by everyone yet" } }), same: [invoice] }], unclear: [], dropped: 0, agree: [pair(2, { about: "The deposit", words: "$18,000", says: "$18,000.00", record: invoice })] }, ["The calendar couldn't be read right now."]);
    await click("Check the records");
    expect(sent()).toEqual([["/api/docs/d1/findings", { kind: "records" }]]);
    expect(panel()).toContain("Check against the records");
    expect(panel()).toContain("Here: “$14,800”");
    expect(panel()).toContain("On file: “$15,200.00”");
    expect(panel()).toContain("Not signed by everyone yet");
    expect(panel()).toContain("The same as here in");
    expect(panel()).not.toContain("Compare these yourself");
    expect(panel()).not.toContain("left out");
    // The record's own words are there too, for what's the same.
    expect(document.querySelector("details")!.textContent).toContain("On file: “$18,000.00”");
    expect(panel()).toContain("The calendar couldn't be read right now.");
    expect(document.querySelector("details")!.open).toBe(false);
    expect(document.querySelector("summary")!.textContent).toBe("1 the same");
    const links = [...document.querySelectorAll("aside a")].map((a) => [a.getAttribute("href"), a.getAttribute("target")]);
    expect(links).toEqual([["/agreements/a1", "_blank"], ["/invoices/i7", "_blank"], ["/invoices/i7", "_blank"]]);
    await click("Go to Rent is $14,800 a month.");
    expect(onGoTo).toHaveBeenCalledWith(pair(1).from);

    expect(panel()).not.toContain("Only suggested");

    comes({ status: "compared", differ: [], agree: [pair(1, { suggested: true })], unclear: [], dropped: 0 });
    await click("Check the records");
    expect(panel()).toContain("Only suggested");
    expect(panel()).toContain("Everything Spector compared is the same in the records.");

    // What code can't compare is said to be the person's to look at, and nothing is said to be all right.
    comes({ status: "compared", differ: [], agree: [pair(1)], unclear: [pair(2, { about: "The notice", words: "one month's", says: "30 days" })], dropped: 2 });
    await click("Check the records");
    expect(panel()).toContain("Nothing Spector could compare is different in the records.");
    expect(panel()).toContain("Compare these yourself");
    expect(panel()).toContain("Here: “one month's”");
    expect(panel()).toContain("2 more were left out: Spector couldn't find them where it said, or the list was full.");
    comes({ status: "unmatched" }, ["Agreements couldn't be read right now."]);
    await click("Check the records");
    expect(panel()).toContain("Spector found nothing in the document to compare with the records you can open.Agreements couldn't be read right now.");
    comes({ status: "no_records" });
    await click("Check the records");
    expect(panel()).toContain("There's nothing on file that you can open to check it against.");
  });

  it("says so when there's nothing of the kind, and asks again for the same thing after it failed", async () => {
    await show();
    comes({ status: "none" });
    await click("Dates");
    expect(panel()).toContain("Spector found no dates or deadlines to act on in the document.");
    fetched.mockResolvedValueOnce(Response.json({ error: "Spector couldn't read the document. Try again." }, { status: 500 }));
    await click("Defined terms");
    expect(panel()).toContain("Spector couldn't read the document. Try again.");
    comes({ status: "none" });
    await click("Try again");
    expect(sent().slice(1)).toEqual([["/api/docs/d1/findings", { kind: "terms" }], ["/api/docs/d1/findings", { kind: "terms" }]]);
    expect(panel()).toContain("Spector found no defined terms in the document.");
  });
});
