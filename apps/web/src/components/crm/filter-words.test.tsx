// @vitest-environment jsdom
import { clientQueryToParams, DEFAULT_CLIENT_QUERY, parseClientQuery, placeClientFilters, type ClientQuery, type Condition, type FilterWords } from "@spector/core";
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { useFilterWords } from "./filter-words";
import { SearchBox } from "./quick-filters";

/*
 * Filters in words, in a list's search box (M1, Slice 6), against a stubbed route and an address of its own. What the
 * route answers is tested in server/crm/filter-words.test.ts, and where filters go in core's filter-words.test.ts.
 */

const LITIGATION: Condition = { property: "practice_area", op: "any", value: ["Litigation"] };
const QUIET: Condition = { property: "last_activity_at", op: "over_days", value: 60 };
const REFERRAL: Condition = { property: "source", op: "contains", value: "referral" };
const WORDS = "litigation clients quiet for 60 days";
const FILTERS = ["q", "attorney", "status", "practice", "activity", "more", "adv"] as const;

let root: Root | null = null;
let given: FilterWords | { error: string };
let status = 200;
let waits: Promise<void> | null = null;
const sent: Record<string, unknown>[] = [];
let shown: ClientQuery;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  given = { status: "filters", groups: [[LITIGATION, QUIET]], notUsed: [] };
  status = 200;
  waits = null;
  sent.length = 0;
  vi.useFakeTimers();
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    expect(url).toBe("/api/crm/filters");
    sent.push(JSON.parse(init.body as string));
    await Promise.race([waits, new Promise((_, no) => init.signal!.addEventListener("abort", () => no(new Error("stopped"))))]);
    return Response.json(given, { status });
  }));
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** The search box and what's said under it, over a query kept as the address keeps it. */
function List({ start, on = true }: { start: ClientQuery; on?: boolean }) {
  const [query, setQuery] = useState(start);
  useState(() => (shown = start));
  const show = (next: ClientQuery) => {
    shown = parseClientQuery(clientQueryToParams(next));
    setQuery(shown);
  };
  const words = useFilterWords<ClientQuery>({ object: "client", on, query, filters: FILTERS, view: query.view === "leads" ? "Leads" : null, place: placeClientFilters, show });
  return (
    <>
      <SearchBox label="Search clients" placeholder="" value={query.q} onSearch={(q) => show({ ...query, q })} offer={words.offer} />
      <button onClick={() => show({ ...query, practice: [] })}>Take off practice</button>
      {words.note}
    </>
  );
}
const open = async (start: Partial<ClientQuery> = {}, on = true) => {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root!.render(<List start={{ ...DEFAULT_CLIENT_QUERY, ...start }} on={on} />));
};
const box = () => document.querySelector<HTMLInputElement>("input")!;
const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent!.startsWith(name) || b.getAttribute("aria-label") === name);
const press = async (name: string) => {
  const its = button(name);
  if (!its) throw new Error(`No ${name} in: ${document.body.textContent}`);
  await act(async () => its.click());
};
const type = async (value: string) => {
  await act(async () => {
    box().focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(box(), value);
    box().dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => vi.advanceTimersByTimeAsync(300));
};
const key = (init: KeyboardEventInit) => act(async () => void box().dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, ...init })));
const said = () => document.querySelector('[role="status"]')?.textContent ?? "";
const text = () => document.body.textContent!;
const OFFER = "Make filters from this";

describe("what's offered", () => {
  it("is filters, once a few words are typed, and the search goes on as ever", async () => {
    await open();
    await type("Marcus Hale");
    expect(button(OFFER)).toBeUndefined();
    await type(WORDS);
    expect(button(OFFER)).toBeDefined();
    expect(shown.q).toBe(WORDS);
    await key({ key: "Enter" });
    expect(sent).toEqual([]);
  });

  it("is nothing while it's off", async () => {
    await open({}, false);
    await type(WORDS);
    await key({ key: "Enter", metaKey: true });
    expect(button(OFFER)).toBeUndefined();
    expect(sent).toEqual([]);
  });
});

describe("filters from words", () => {
  it("are put on the list, with whose words they're from and what they leave out, and Undo brings it all back", async () => {
    given = { status: "filters", groups: [[LITIGATION, QUIET]], notUsed: ["who pay late"] };
    await open({ status: ["client"] });
    await type(`${WORDS} who pay late`);
    await press(OFFER);
    expect(sent).toEqual([{ object: "client", words: `${WORDS} who pay late` }]);
    expect(shown).toMatchObject({ q: "", status: ["client"], practice: ["Litigation"], more: [QUIET] });
    expect(box().value).toBe("");
    expect(document.activeElement).toBe(box());
    expect(said()).toBe(`Filters made from “${WORDS} who pay late”. Not used: “who pay late”. Clients with no activity at all aren't in the list. Filters that were on still are.`);

    await press("Undo");
    expect(shown).toMatchObject({ q: `${WORDS} who pay late`, status: ["client"], practice: [], more: [] });
    expect(box().value).toBe(`${WORDS} who pay late`);
    expect(said()).toBe("");
  });

  it("are asked for with the keyboard too, before the search has run", async () => {
    await open({ view: "leads" });
    await act(async () => {
      box().focus();
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(box(), "open litigation");
      box().dispatchEvent(new Event("input", { bubbles: true }));
    });
    await key({ key: "Enter", ctrlKey: true });
    await act(async () => vi.advanceTimersByTimeAsync(300));
    expect(sent).toEqual([{ object: "client", words: "open litigation" }]);
    expect(box().value).toBe("");
    expect(shown).toMatchObject({ view: "leads", q: "", practice: ["Litigation"] });
    expect(said()).toContain("Only the Leads view is searched.");
  });

  it("of more than one kind are in Advanced filters, and it says when they took another's place", async () => {
    given = { status: "filters", groups: [[LITIGATION], [REFERRAL]], notUsed: [] };
    await open({ adv: [[QUIET]] });
    await type("litigation or from a referral");
    await press(OFFER);
    expect(shown.adv).toEqual([[LITIGATION], [REFERRAL]]);
    expect(said()).toContain("They're in Advanced filters, in place of the ones that were there.");
  });

  it("are spoken of only while they're what's on", async () => {
    await open();
    await type(WORDS);
    await press(OFFER);
    expect(text()).toContain("Undo");
    await press("Take off practice");
    expect(text()).not.toContain("Undo");
    expect(said()).toBe("");
  });

  it("change nothing when there's no room for them", async () => {
    const full = Array.from({ length: 10 }, (_, i): Condition => ({ property: "email", op: "contains", value: String(i) }));
    await open({ more: full });
    await type(WORDS);
    given = { status: "filters", groups: [[REFERRAL]], notUsed: [] };
    await press(OFFER);
    expect(shown).toMatchObject({ q: WORDS, more: full });
    expect(said()).toContain("no room");
    await press("Hide");
    expect(said()).toBe("");
  });
});

describe("when none come back", () => {
  it.each([
    [{ status: "none" }, "nothing in that to filter this list by"],
    [{ status: "refused" }, "can't make filters from that"],
  ] as [FilterWords, string][])("says so, and leaves the list as it was: %o", async (answer, says) => {
    given = answer;
    await open({ practice: ["Maritime"] });
    await type(WORDS);
    await press(OFFER);
    expect(said()).toContain(says);
    expect(shown).toMatchObject({ q: WORDS, practice: ["Maritime"], more: [] });
    // Typing on puts it away.
    await type("Bellhaven");
    expect(said()).toBe("");
  });

  it("offers to try again, but not what would be refused again", async () => {
    [given, status] = [{ error: "Spector isn't available right now. Try again later." }, 503];
    await open();
    await type(WORDS);
    await press(OFFER);
    expect(said()).toContain("isn't available right now");
    [given, status] = [{ error: "This names Bellhaven, a client who declined AI use." }, 403];
    await press("Try again");
    expect(sent).toHaveLength(2);
    expect(said()).toContain("declined AI use");
    expect(button("Try again")).toBeUndefined();
  });

  it("can be stopped, by Stop or by typing something else, and a late answer changes nothing", async () => {
    let answer = () => {};
    waits = new Promise((done) => (answer = done));
    await open();
    await type(WORDS);
    await press(OFFER);
    expect(said()).toBe("Making filters");
    expect(button(OFFER)).toBeUndefined();
    await press("Stop");
    expect(said()).toBe("");
    await key({ key: "Enter", metaKey: true });
    expect(said()).toBe("Making filters");
    await type("Bellhaven");
    await act(async () => answer());
    expect(shown).toMatchObject({ q: "Bellhaven", practice: [], more: [] });
    expect(said()).toBe("");
  });
});
