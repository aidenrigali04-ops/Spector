// @vitest-environment jsdom
import type { Cleanup, CleanupItem } from "@spector/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { DataQuality } from "@/server/crm/data-quality";
import { ShellContext } from "../shell/shell-context";
import { TooltipProvider } from "../ui";
import type { Merged } from "./merge-sheet";

/*
 * Cleanup in the data quality list (M1, Slice 6), against a stubbed route: asking, stopping and failing, and what each
 * proposal does when it's accepted, dismissed and undone. What the route reads is tested in server/crm/cleanup.test.ts.
 */

const saveProperty = vi.hoisted(() => vi.fn());
const dismissIssue = vi.hoisted(() => vi.fn());
const undoDismissIssue = vi.hoisted(() => vi.fn());
const dismissDuplicate = vi.hoisted(() => vi.fn());
const undoDismissDuplicate = vi.hoisted(() => vi.fn());
const refresh = vi.hoisted(() => vi.fn());
const sheet = vi.hoisted(() => ({ props: null as { object: string; pair: string[]; onMerged: (m: Merged) => void; onClose: () => void } | null }));
vi.mock("@/app/(paper)/(app)/clients/property-actions", () => ({ saveProperty }));
vi.mock("@/app/(paper)/(app)/clients/data-quality-actions", () => ({ dismissIssue, undoDismissIssue }));
vi.mock("@/app/(paper)/(app)/clients/merge-actions", () => ({ dismissDuplicate, undoDismissDuplicate }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: () => {}, replace: () => {} }), useSearchParams: () => new URLSearchParams() }));
vi.mock("./merge-sheet", () => ({
  MergeSheet: (props: NonNullable<typeof sheet.props>) => {
    sheet.props = props;
    return <div role="dialog">Merge</div>;
  },
}));

const { DataQualityList } = await import("./data-quality");

const FERN = "00000000-0000-4000-8000-0000000000e1";
const FERN_2 = "00000000-0000-4000-8000-0000000000e2";
const LENA = "00000000-0000-4000-8000-0000000000e3";
const OMAR = "00000000-0000-4000-8000-0000000000e4";
const NAME = "Fernwood Nurseries Inc.";
const PAIR: CleanupItem = { kind: "duplicate", key: `client:${FERN}:${FERN_2}`, object: "client", a: { id: FERN, name: NAME, detail: "fernwood.example" }, b: { id: FERN_2, name: "Fernwod Nurseries", detail: null }, why: "The second is misspelled." };
const COMPANY: CleanupItem = { kind: "company", key: `company:${LENA}`, person: { id: LENA, name: "Lena Marsh", detail: NAME }, client: { id: FERN, name: NAME }, from: "Fernwood" };
const ROLE: CleanupItem = { kind: "role", key: `role:${OMAR}`, person: { id: OMAR, name: "Omar Reyes", detail: null }, client: { id: FERN, name: NAME }, title: "Accounts payable", role: "billing_contact" };
const ALL = [PAIR, COMPANY, ROLE];
const DATA: DataQuality = {
  formatting: [],
  roles: [{ id: OMAR, name: "Omar Reyes", title: "Accounts payable", client: { id: FERN, name: NAME } }],
  stale: [],
  hubspot: null,
  limited: { formatting: false, roles: false, stale: false, hubspot: false },
};

const notify = vi.fn();
let root: Root;
let given: Cleanup | { error: string };
let status = 200;
let waits: Promise<void> | null = null;
const sent: { looked: string[] }[] = [];
const cleanup = (items: CleanupItem[], more = false): Cleanup => ({ items, looked: items.map((i) => i.key), more });

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  vi.clearAllMocks();
  given = cleanup(ALL);
  status = 200;
  waits = null;
  sent.length = 0;
  sheet.props = null;
  for (const done of [dismissIssue, undoDismissIssue, dismissDuplicate, undoDismissDuplicate]) done.mockResolvedValue({ ok: true });
  saveProperty.mockImplementation(async ({ value }: { value: unknown }) => ({ ok: true, value }));
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: RequestInit) => {
    expect(url).toBe("/api/crm/cleanup");
    sent.push(JSON.parse(init.body as string));
    await Promise.race([waits, new Promise((_, no) => init.signal!.addEventListener("abort", () => no(new Error("stopped"))))]);
    return Response.json(given, { status });
  }));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

async function open(looks = true) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root.render(
      <ShellContext.Provider value={{ notify } as never}>
        <TooltipProvider>
          <DataQualityList data={DATA} now="2026-12-29T15:00:00.000Z" timeZone="America/New_York" looks={looks} />
        </TooltipProvider>
      </ShellContext.Provider>,
    ),
  );
  if (looks) await tab("Cleanup");
}
const tabs = () => [...document.querySelectorAll<HTMLElement>("[role=tab]")];
const tab = (name: string) => act(async () => void tabs().find((t) => t.textContent?.startsWith(name))!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 })));
const button = (name: string) => [...document.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent?.trim() === name || b.getAttribute("aria-label") === name);
const click = (name: string) => act(async () => button(name)!.click());
const rows = () => [...document.querySelectorAll("[role=tabpanel] tbody tr")].map((r) => r.textContent!);
const says = () => document.querySelector("[role=tabpanel] [role=status]")!.textContent;
const undo = async () => {
  let done = false;
  await act(async () => {
    done = await notify.mock.calls.at(-1)![1].undo.run();
  });
  return done;
};

describe("looking", () => {
  it("is offered where it's on, and reads nothing until it's asked to", async () => {
    await open(false);
    expect(tabs().map((t) => t.textContent)).toEqual(["Formatting0", "Missing roles1", "Stale records0"]);
    act(() => root.unmount());
    document.body.innerHTML = "";
    await open();
    expect(tabs().at(-1)!.textContent).toBe("Cleanup");
    expect(document.body.textContent).toContain("Clients who declined AI use are left out.");
    expect(sent).toEqual([]);
  });

  it("lists each proposal with why, and keeps them while another tab is open", async () => {
    await open();
    await click("Look for more to fix");
    expect(sent).toEqual([{ looked: [] }]);
    expect(rows()[0]).toMatch(/Fernwood Nurseries Inc\..*Fernwod Nurseries.*May be the same client.*The second is misspelled\./);
    expect(rows()[1]).toMatch(/Lena Marsh.*Fernwood.*Fernwood Nurseries Inc\./);
    expect(rows()[2]).toMatch(/Omar Reyes.*Billing contact.*Job title: Accounts payable\./);
    expect(says()).toBe("3 proposals.");
    await tab("Formatting");
    expect(tabs().at(-1)!.textContent).toBe("Cleanup3");
    await tab("Cleanup");
    expect(rows()).toHaveLength(3);
  });

  it("looks through more without what it read, and adds what it finds", async () => {
    given = cleanup([PAIR], true);
    await open();
    await click("Look for more to fix");
    given = cleanup([COMPANY]);
    await click("Look through more");
    expect(sent[1]).toEqual({ looked: [PAIR.key] });
    expect(rows()).toHaveLength(2);
    expect(button("Look again")).toBeDefined();
  });

  it("says when there's nothing, and when there's more to read", async () => {
    given = cleanup([], true);
    await open();
    await click("Look for more to fix");
    expect(document.body.textContent).toContain("There are more records to look through.");
    given = cleanup([]);
    await click("Look through more");
    expect(document.body.textContent).toContain("Nothing more to fix");
  });

  it("can be stopped, and asked for again", async () => {
    waits = new Promise(() => {});
    await open();
    await click("Look for more to fix");
    expect(says()).toBe("Spector is looking through the records…");
    await click("Stop");
    expect(says()).toBe("Stopped. Nothing was changed.");
    waits = null;
    await click("Look for more to fix");
    expect(rows()).toHaveLength(3);
  });

  it("says what went wrong, keeps what was found, and offers another try only when one could help", async () => {
    given = cleanup([PAIR], true);
    await open();
    await click("Look for more to fix");
    given = { error: "You've reached today's limit for Spector. Try again tomorrow." };
    status = 429;
    await click("Look through more");
    expect(says()).toBe("You've reached today's limit for Spector. Try again tomorrow.");
    expect(rows()).toHaveLength(1);
    given = { error: "Not found." };
    status = 404;
    await click("Try again");
    expect(says()).toBe("Not found.");
    expect(button("Try again")).toBeUndefined();
  });
});

describe("a proposal", () => {
  const found = async () => {
    await open();
    await click("Look for more to fix");
  };

  it("of a company is saved over what was read, with Undo to its place", async () => {
    await found();
    await click("Accept the company for Lena Marsh");
    expect(saveProperty).toHaveBeenCalledWith({ object: "person", id: LENA, property: "company", expected: "Fernwood", value: NAME });
    expect(rows()).toHaveLength(2);
    expect(await undo()).toBe(true);
    expect(saveProperty).toHaveBeenLastCalledWith({ object: "person", id: LENA, property: "company", expected: NAME, value: "Fernwood" });
    expect(rows()[1]).toContain("Lena Marsh");
  });

  it("of a role is saved, and leaves the list of people with none", async () => {
    await found();
    await click("Add role for Omar Reyes: Billing contact");
    expect(saveProperty).toHaveBeenCalledWith({ object: "person", id: OMAR, property: "client_roles", expected: [], value: ["billing_contact"] });
    expect(notify.mock.calls.at(-1)![0]).toBe(`Omar Reyes is now Billing contact at ${NAME}`);
    expect(tabs()[1]!.textContent).toBe("Missing roles0");
    expect(await undo()).toBe(true);
    expect(tabs()[1]!.textContent).toBe("Missing roles1");
    expect(rows()).toHaveLength(3);
  });

  it("stays when it couldn't be saved, and goes when the record has changed", async () => {
    await found();
    saveProperty.mockRejectedValueOnce(new Error("offline"));
    await click("Accept the company for Lena Marsh");
    expect(notify.mock.calls.at(-1)![0]).toContain("Couldn't reach Spector");
    expect(rows()).toHaveLength(3);
    saveProperty.mockResolvedValueOnce({ ok: false, reason: "changed", by: "Sam Reyes", message: "" });
    await click("Accept the company for Lena Marsh");
    expect(notify.mock.calls.at(-1)![0]).toBe("Sam Reyes changed the company on Lena Marsh since this list was read.");
    expect(refresh).toHaveBeenCalled();
    expect(rows()).toHaveLength(2);
  });

  it("dismissed stays off the list for the firm, with Undo", async () => {
    await found();
    await click("Dismiss the company for Lena Marsh");
    expect(dismissIssue).toHaveBeenCalledWith({ object: "person", id: LENA, issue: "format:company", value: "Fernwood" });
    expect(await undo()).toBe(true);
    await click("No role needed for Omar Reyes");
    expect(dismissIssue).toHaveBeenLastCalledWith({ object: "person", id: OMAR, issue: "roles", value: [] });
    expect(tabs()[1]!.textContent).toBe("Missing roles0");
    await click(`Not duplicates: ${NAME} and Fernwod Nurseries`);
    expect(dismissDuplicate).toHaveBeenCalledWith({ object: "client", a: FERN, b: FERN_2 });
    expect(rows()).toHaveLength(1);
    expect(await undo()).toBe(true);
    expect(rows()[0]).toContain(NAME);
  });

  it("of two that are one opens in the merge sheet, and nothing is merged by looking", async () => {
    await found();
    expect(sheet.props).toBeNull();
    await click(`Review ${NAME} and Fernwod Nurseries`);
    expect(sheet.props).toMatchObject({ object: "client", pair: [FERN, FERN_2] });
    // The other was kept, so what was said of this one and its people is said of nobody.
    await act(async () => sheet.props!.onMerged({ keptId: FERN_2, keptName: "Fernwod Nurseries", mergedId: FERN }));
    expect(rows()).toEqual([]);
    expect(refresh).toHaveBeenCalled();
    expect(document.querySelector("[role=dialog]")).toBeNull();
  });
});
