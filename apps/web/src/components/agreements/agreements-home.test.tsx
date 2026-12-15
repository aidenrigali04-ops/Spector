// @vitest-environment jsdom
import { DEFAULT_AGREEMENTS_QUERY, type AgreementsQuery } from "@spector/core/agreements";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { WaitingOnYou } from "@/server/agreements/desk";
import type { AgreementRow, AgreementTemplate } from "@/server/agreements/queries";
import type { DeskProps } from "./agreements-home";

/*
 * Agreements' home, the document desk: pages to start from (a blank one first), what waits on the reader with the one
 * thing to do about it, then recent agreements as pages or a table. It opens on the reader's own, and a search or a
 * filter puts its results first. Whatever is empty says what would be there, and the way to something.
 */

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }));
const agreementAction = vi.hoisted(() => vi.fn());
const notify = vi.hoisted(() => vi.fn());
const opened = vi.hoisted(() => ({ with: null as { open: boolean; initialTemplate: { id: string } | null } | null }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/app/(paper)/(app)/agreements/actions", () => ({ agreementAction }));
vi.mock("../shell/shell-context", () => ({ useShell: () => ({ notify }) }));
vi.mock("./new-agreement-dialog", () => ({
  NewAgreementDialog: (props: { open: boolean; initialTemplate: { id: string } | null }) => {
    opened.with = props;
    return null;
  },
}));

const { AgreementsHome } = await import("./agreements-home");
const { forgetPersistentStateForTests } = await import("@/lib/use-persistent-state");

const DANA = { id: "u-dana", email: "dana@example.com" };
const NOW = "2026-12-14T15:00:00.000Z";
const MINE: AgreementsQuery = { ...DEFAULT_AGREEMENTS_QUERY, owner: "me" };
const none = { all: 0, draft: 0, sent: 0, viewed: 0, completed: 0, declined: 0, expired: 0, voided: 0 };
const letter = (over: Partial<AgreementRow> = {}): AgreementRow =>
  ({
    id: "ag-1",
    title: "Engagement letter · Lease renewal",
    status: "sent",
    client_id: "c-1",
    client_name: "Bellhaven Marine Supply Inc.",
    matter_id: "m-1",
    matter_number: "2026-0002",
    matter_title: "Lease renewal",
    owner_id: "u-dana",
    owner_name: "Dana Okafor",
    value_cents: 250000,
    currency: "USD",
    expires_at: "2026-12-28T15:00:00.000Z",
    sent_at: NOW,
    completed_at: null,
    created_at: NOW,
    recipients: [
      { id: "r-dana", name: "Dana Okafor", email: "dana@example.com", role: "signer", status: "sent", color: 1, signing_order: 1 },
      { id: "r-marcus", name: "Marcus Hale", email: "marcus.hale@example.com", role: "signer", status: "pending", color: 0, signing_order: 2 },
    ],
    last_event_kind: "sent",
    last_event_at: NOW,
    last_event_actor: "Dana Okafor",
    last_activity_at: NOW,
    my_turn: false,
    approval_hold: null,
    ...over,
  }) as AgreementRow;
const waits = (over: Partial<WaitingOnYou> = {}): WaitingOnYou => ({ ...letter({ my_turn: true }), why: "sign", asked_by: null, note: null, ...over });
const ENGAGEMENT = { id: "t-eng", name: "Engagement letter", category: "engagement", description: "Scope and fees.", roles: [{ key: "client", kind: "signer", label: "Client" }], source: "firm", preview: ["Engagement letter"], updated_at: "", updated_by_name: null } as AgreementTemplate;

let root: Root | null = null;
let host: HTMLDivElement;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  vi.useFakeTimers();
  agreementAction.mockReset();
  notify.mockReset();
  for (const f of Object.values(router)) f.mockReset();
  window.localStorage.clear();
  forgetPersistentStateForTests();
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
  vi.useRealTimers();
});

function show(over: Partial<DeskProps> = {}) {
  if (!root) {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  }
  const agreements = over.agreements ?? [letter()];
  act(() =>
    root!.render(
      <TooltipProvider>
        <AgreementsHome
          query={MINE}
          agreements={agreements}
          counts={{ ...none, all: agreements.length, sent: agreements.length }}
          more={false}
          waiting={{ items: [], total: 0 }}
          previews={{}}
          templates={[ENGAGEMENT]}
          clientName={null}
          matterName={null}
          reader={DANA}
          timeZone="America/New_York"
          now={NOW}
          outbox={0}
          firmHasAny
          {...over}
        />
      </TooltipProvider>,
    ),
  );
}
const button = (name: string | RegExp) =>
  [...document.querySelectorAll<HTMLElement>("button")].find((b) => {
    const label = b.getAttribute("aria-label") ?? b.textContent!.trim();
    return typeof name === "string" ? label === name : name.test(label);
  })!;
const press = (el: HTMLElement) => act(async () => el.click());
const headings = () => [...host.querySelectorAll("h2")].map((h) => h.textContent);
const search = () => host.querySelector<HTMLInputElement>('input[type="search"]')!;
const type = (value: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search(), value);
    search().dispatchEvent(new Event("input", { bubbles: true }));
  });
const key = (k: string, el: HTMLElement = document.body) => act(() => void el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })));

describe("starting an agreement", () => {
  it("opens New agreement on a blank page, on a template, or on the gallery when the strip is folded", async () => {
    show();
    expect(headings()).toEqual(["Start an agreement", "Recent"]);
    await press(button("Blank"));
    expect(opened.with).toMatchObject({ open: true, initialTemplate: { id: "blank" } });
    await press(button(/Engagement letterFirm$/));
    expect(opened.with).toMatchObject({ open: true, initialTemplate: { id: "t-eng" } });
    await press(button("Hide templates"));
    expect(button("Show templates").getAttribute("aria-expanded")).toBe("false");
    await press(button("New agreement"));
    expect(opened.with).toMatchObject({ open: true, initialTemplate: null });
  });
});

describe("waiting on you", () => {
  it("says why and what follows, and Sign now opens the reader's own page", async () => {
    show({ waiting: { items: [waits()], total: 1 } });
    expect(headings()[1]).toBe("Waiting on you · 1");
    expect(host.textContent).toContain("Sign it, then it goes to Marcus Hale");
    agreementAction.mockResolvedValue({ ok: true, data: { link_path: "/sign/abc", role: "signer" } });
    await press(button("Sign now"));
    expect(agreementAction).toHaveBeenCalledWith("get_my_signing_link", { agreement_id: "ag-1" });
    expect(router.push).toHaveBeenCalledWith("/sign/abc?from=spector");
  });

  it("says it when it isn't their turn any more, and reads the desk again", async () => {
    show({ waiting: { items: [waits()], total: 1 } });
    agreementAction.mockResolvedValue({ ok: false, error: "conflict", message: "You've already signed it." });
    await press(button("Sign now"));
    expect(notify).toHaveBeenCalledWith("You've already signed it.");
    expect(router.refresh).toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
  });

  it("names who asked for an approval or for changes, with what they said", () => {
    show({
      waiting: {
        items: [
          waits({ id: "ag-2", status: "draft", why: "approval", asked_by: "Priya Natarajan", note: "Rates match Thursday's call." }),
          waits({ id: "ag-3", status: "draft", why: "changes", asked_by: "Sam Reyes", note: "Use the 2027 rates." }),
        ],
        total: 6,
      },
    });
    expect(host.textContent).toContain("Priya Natarajan asked for your approval before it's sent");
    expect(host.textContent).toContain("“Rates match Thursday's call.”");
    expect(host.textContent).toContain("Sam Reyes asked for changes before it's sent");
    const links = [...host.querySelectorAll("a")].map((a) => [a.textContent, a.getAttribute("href")]);
    expect(links).toContainEqual(["Review and approve", "/agreements/ag-2"]);
    expect(links).toContainEqual(["Make the changes", "/agreements/ag-3"]);
    expect(links).toContainEqual(["Show all", "/agreements?owner=turn"]);
  });
});

describe("recent agreements", () => {
  it("draws each as a page that says whose it is and where it stands, or lists them", async () => {
    const withMarcus = letter().recipients.slice(1).map((r) => ({ ...r, status: "sent" as const }));
    show({ agreements: [letter({ recipients: withMarcus }), letter({ id: "ag-2", status: "completed", completed_at: "2026-12-13T15:00:00.000Z" })] });
    const cards = [...host.querySelectorAll('ul[aria-label="Agreements"] > li')].map((c) => c.textContent);
    expect(cards[0]).toContain("Bellhaven Marine Supply Inc. · Lease renewal · $2,500");
    expect(cards[0]).toContain("Sent · not opened");
    expect(cards[1]).toContain("Signed yesterday");
    show({ query: { ...MINE, layout: "list" } });
    expect(host.querySelectorAll("tbody tr")).toHaveLength(1);
  });

  it("keeps whose, the search and the layout in the address", async () => {
    show();
    const go = async (el: HTMLElement) => {
      await press(el);
      return router.replace.mock.lastCall![0];
    };
    const option = (name: string) => [...host.querySelectorAll<HTMLElement>('[role="radio"]')].find((o) => o.textContent === name)!;
    expect(await go(option("Whole firm"))).toBe("/agreements?owner=anyone");
    // The next change adds to it, though the desk asked for hasn't loaded yet.
    expect(await go(option("List"))).toBe("/agreements?owner=anyone&layout=list");
    // Once another desk is there (Back, say), the next one starts from that.
    show({ query: { ...MINE } });
    expect(await go(option("List"))).toBe("/agreements?layout=list");
  });

  it("keeps a search and a filter asked for one on top of the other, in either order", async () => {
    const wholeFirm = () => press([...host.querySelectorAll<HTMLElement>('[role="radio"]')].find((o) => o.textContent === "Whole firm")!);
    show();
    type("lease");
    act(() => void vi.advanceTimersByTime(250));
    await wholeFirm();
    expect(router.replace).toHaveBeenLastCalledWith("/agreements?q=lease", { scroll: false });

    show({ query: { ...MINE } });
    type("nda");
    await wholeFirm();
    expect(router.replace).toHaveBeenLastCalledWith("/agreements?owner=anyone", { scroll: false });
    act(() => void vi.advanceTimersByTime(250));
    expect(router.replace).toHaveBeenLastCalledWith("/agreements?q=nda", { scroll: false });
  });

  it("searches what's shown as they type, at once on Enter, and clears on Escape", () => {
    show();
    key("/");
    expect(document.activeElement).toBe(search());
    type("lease");
    expect(router.replace).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(250));
    // The desk showed theirs, so the search looks in theirs; the results offer the rest.
    expect(router.replace).toHaveBeenLastCalledWith("/agreements?q=lease&owner=me", { scroll: false });
    show({ query: { ...MINE, q: "lease" }, waiting: null });
    type("lease r");
    key("Enter", search());
    expect(router.replace).toHaveBeenLastCalledWith("/agreements?q=lease+r&owner=me", { scroll: false });
    key("Escape", search());
    expect(search().value).toBe("");
    expect(router.replace).toHaveBeenLastCalledWith("/agreements", { scroll: false });
  });

  it("puts the results first, and offers the whole firm's", async () => {
    show({ query: { ...MINE, q: "lease" }, waiting: null });
    expect(headings()).toEqual(["1 agreement of yours"]);
    await press(button("Look through the whole firm's"));
    expect(router.replace).toHaveBeenLastCalledWith("/agreements?q=lease", { scroll: false });
    await press(button("New agreement"));
    expect(opened.with).toMatchObject({ open: true, initialTemplate: null });
  });

  it("names a client or matter it's narrowed to, and lets go of it", async () => {
    const client = "5eed0000-0000-4000-8000-0000000000c1";
    show({ query: { ...DEFAULT_AGREEMENTS_QUERY, client }, waiting: null, clientName: "Bellhaven Marine Supply Inc." });
    expect(host.textContent).toContain("Bellhaven Marine Supply Inc.");
    await press(button("Show every client"));
    expect(router.replace).toHaveBeenLastCalledWith("/agreements?owner=anyone", { scroll: false });
  });

  it("says when there are more than it draws", async () => {
    show({ more: true });
    await press(button("Show more in a list"));
    expect(router.replace).toHaveBeenLastCalledWith("/agreements?layout=list", { scroll: false });
  });
});

describe("with nothing to show", () => {
  it.each<[string, Partial<DeskProps>, string, string | null, string | null]>([
    ["a firm's first", { firmHasAny: false }, "No agreements yet", null, null],
    ["none of their own", {}, "Nothing of yours yet", "Show the whole firm's", "/agreements?owner=anyone"],
    ["a search of their own", { query: { ...MINE, q: "nda" } }, "Nothing of yours for “nda”", "Look through the whole firm's", "/agreements?q=nda"],
    ["a status of their own", { query: { ...MINE, status: "voided" } }, "No voided agreements of yours", "Clear filters", "/agreements"],
    ["a search of everyone's", { query: { ...DEFAULT_AGREEMENTS_QUERY, q: "nda" } }, "Nothing found for “nda”", "Clear filters", "/agreements?owner=anyone"],
    ["nothing waiting", { query: { ...DEFAULT_AGREEMENTS_QUERY, owner: "turn" } }, "Nothing is waiting on you", "Back to your agreements", "/agreements"],
  ])("says what would be there, and the way on: %s", async (_, over, title, way, href) => {
    show({ agreements: [], waiting: null, ...over });
    expect(headings().at(-1)).toBe(title);
    if (!way) return;
    await press(button(way));
    expect(router.replace).toHaveBeenLastCalledWith(href, { scroll: false });
  });
});
