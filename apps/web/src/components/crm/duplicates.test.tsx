// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { DuplicatePair, MergeEffect, MergePreview, MergeSide } from "@/server/crm/merge";
import type { TimelineItem } from "@/server/crm/timeline";
import { ShellContext } from "../shell/shell-context";
import { TooltipProvider } from "../ui";

/*
 * Manage duplicates and the merge sheet (Task 33b): the sheet's default picks, Keep this one, a refused merge's
 * reason, and Not duplicates with Undo. The actions and the database are tested in clients/merge.test.ts and
 * packages/db/test/merge.test.ts.
 */

const loadMergePreview = vi.hoisted(() => vi.fn());
const mergeRecords = vi.hoisted(() => vi.fn());
const dismissDuplicate = vi.hoisted(() => vi.fn());
const undoDismissDuplicate = vi.hoisted(() => vi.fn());
const refresh = vi.hoisted(() => vi.fn());
vi.mock("@/app/(paper)/(app)/clients/merge-actions", () => ({
  loadMergePreview,
  mergeRecords,
  dismissDuplicate,
  undoDismissDuplicate,
  findMergeCandidates: vi.fn().mockResolvedValue([]),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: () => {}, replace: () => {} }) }));

const { MergeSheet } = await import("./merge-sheet");
const { DuplicatesList } = await import("./duplicates");
const { TimelineCard, TimelineSubject } = await import("./timeline");

const KEPT_ID = "00000000-0000-4000-8000-0000000000c1";
const OTHER_ID = "00000000-0000-4000-8000-0000000000c2";

const side = (id: string, name: string, values: Record<string, unknown>, counts: Record<string, number> = {}): MergeSide => ({
  id,
  name,
  detail: null,
  createdAt: "2026-01-05T15:00:00.000Z",
  lastActivityAt: null,
  values: { name, ...values },
  custom: {},
  client: null,
  counts,
});
const NOBODY: MergeEffect = { opens: null, shared: 0, closes: [], portal: { sees: [], loses: [] } };
const PREVIEW: MergePreview = {
  object: "client",
  sides: [
    side(KEPT_ID, "Quarry Lane Partners", { status: "lead", email: null, domain: "quarrylane.example" }),
    side(OTHER_ID, "Quarry Lane", { status: "client", email: "legal@quarrylane.example", domain: "quarrylane.example" }, { matters: 1, activities: 2 }),
  ],
  defs: [],
  members: [],
  canMerge: true,
  effects: { kept: [NOBODY, NOBODY] },
};
/** The same two, with what a merge would change for people: the first kept, then the second. */
const withEffects = (first: Partial<MergeEffect>, second: Partial<MergeEffect> = {}): MergePreview => ({ ...PREVIEW, effects: { kept: [{ ...NOBODY, ...first }, { ...NOBODY, ...second }] } });
const PAIR: DuplicatePair = {
  a: { id: KEPT_ID, name: "Quarry Lane Partners", detail: "quarrylane.example", createdAt: "2026-01-05T15:00:00.000Z" },
  b: { id: OTHER_ID, name: "Quarry Lane", detail: "quarrylane.example", createdAt: "2026-02-05T15:00:00.000Z" },
  reasons: ["name", "domain"],
};

const notify = vi.fn();
const onMerged = vi.fn();
let root: Root;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.hasPointerCapture ??= () => false;
});
beforeEach(() => {
  vi.clearAllMocks();
  loadMergePreview.mockResolvedValue({ ok: true, preview: PREVIEW });
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
});

async function show(ui: React.ReactElement) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root.render(
      <ShellContext.Provider value={{ notify } as never}>
        <TooltipProvider>{ui}</TooltipProvider>
      </ShellContext.Provider>,
    ),
  );
}
const sheet = () => show(<MergeSheet object="client" pair={[KEPT_ID, OTHER_ID]} timeZone="America/New_York" onClose={() => {}} onMerged={onMerged} />);
const text = () => document.body.textContent ?? "";
const button = (name: string) => [...document.querySelectorAll<HTMLElement>("button")].find((b) => b.textContent?.trim() === name);
const group = (label: string) => document.querySelector<HTMLElement>(`[role="radiogroup"][aria-label="${label}"]`)!;
const picked = (label: string) => group(label).querySelector('[role="radio"][aria-checked="true"]')?.closest("label")?.textContent;
const click = (el: HTMLElement) => act(async () => el.click());

describe("the merge sheet", () => {
  it("picks the kept record's values, and the other's where the kept one has none", async () => {
    await sheet();
    expect(picked("Status")).toBe("Lead");
    expect(picked("Email")).toBe("legal@quarrylane.example");
    // The same website on both isn't a choice.
    expect(document.querySelector('[aria-label="Website"]')).toBeNull();
    expect(text()).toContain("Moves to Quarry Lane Partners: 1 matter and 2 notes, calls and meetings.");
    expect(text()).toContain("Quarry Lane goes to Recently deleted, where it can be restored for 90 days, without what moved.");

    mergeRecords.mockResolvedValue({ ok: true, moved: { matters: 1, activities: 2 } });
    await click(group("Status").querySelectorAll<HTMLElement>('[role="radio"]')[1]!);
    await click(button("Merge")!);
    expect(mergeRecords).toHaveBeenCalledWith({ object: "client", keep: KEPT_ID, other: OTHER_ID, take: ["status", "email"] });
    expect(notify).toHaveBeenCalledWith("Merged into Quarry Lane Partners");
    expect(onMerged).toHaveBeenCalledWith({ keptId: KEPT_ID, keptName: "Quarry Lane Partners", mergedId: OTHER_ID });
  });

  it("keeps the other record instead with Keep this one, its own values then picked", async () => {
    await sheet();
    await click(button("Keep this one")!);
    const cards = [...document.querySelectorAll("[role=dialog] .rounded-md.border.p-3")].map((c) => c.textContent);
    expect(cards[0]).toMatch(/^Quarry LaneKept/);
    expect(picked("Status")).toBe("Client");
    // The kept record's email stays: the other (now Quarry Lane Partners) has none, so there's no row for it.
    expect(document.querySelector('[aria-label="Email"]')).toBeNull();
    expect(text()).toContain("Quarry Lane Partners goes to Recently deleted");

    mergeRecords.mockResolvedValue({ ok: true, moved: {} });
    await click(button("Merge")!);
    expect(mergeRecords).toHaveBeenCalledWith({ object: "client", keep: OTHER_ID, other: KEPT_ID, take: [] });
  });

  it("says why a merge was refused, and changes nothing", async () => {
    mergeRecords.mockResolvedValue({ ok: false, reason: "restricted", message: "Part of this record is on a matter you can't open. Someone on that matter's team can merge it." });
    await sheet();
    await click(button("Merge")!);
    expect(document.querySelector("[role=alert]")?.textContent).toBe("Part of this record is on a matter you can't open. Someone on that matter's team can merge it.");
    expect(onMerged).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalled();
  });

  it("says who will see more and what happens to rates, before anything changes", async () => {
    await sheet();
    expect(text()).not.toContain("Some people at the firm");
    expect(text()).not.toContain("have a rate for someone");
    act(() => root.unmount());

    const [kept, other] = PREVIEW.sides;
    loadMergePreview.mockResolvedValue({
      ok: true,
      preview: {
        ...withEffects({ opens: "team", shared: 2, closes: [{ name: "Priya Natarajan", work: 1 }], portal: { sees: ["Kay Ross"], loses: ["Tom Vale"] } }, { opens: "team" }),
        sides: [kept, { ...other, counts: { ...other.counts, rates: 1 } }],
      },
    });
    await sheet();
    expect(text()).toContain("Some people at the firm can open only one of these clients.");
    expect(text()).toContain("Quarry Lane Partners is shared with 2 people, who will be able to open the matters that move.");
    expect(text()).toContain("Where both clients have a rate for someone, each matter keeps its own.");
    expect(text()).toContain("Priya Natarajan won't be able to open the merged client");
    expect(text()).toContain("Kay Ross signs in to the client portal for one of these clients");
    expect(text()).toContain("Tom Vale won't see anything in the client portal any more");
    // Kept the other way round, nobody it's shared with sees more, and nobody loses it.
    await click(button("Keep this one")!);
    expect(text()).toContain("Some people at the firm can open only one of these clients.");
    expect(text()).not.toContain("is shared with");
    expect(text()).not.toContain("won't be able to open");
    expect(button("Merge")!.hasAttribute("disabled")).toBe(false);
  });

  it("won't join two clients with a wall between them, and says why", async () => {
    loadMergePreview.mockResolvedValue({ ok: true, preview: withEffects({ opens: "walled" }, { opens: "walled" }) });
    await sheet();
    expect(text()).toContain("Some people at the firm are kept out of one of these clients.");
    expect(text()).not.toContain("You can merge them");
    expect(button("Merge")!.hasAttribute("disabled")).toBe(true);
  });

  it("tells someone who can't see the wall only that part of one is on a matter they can't open", async () => {
    loadMergePreview.mockResolvedValue({ ok: true, preview: withEffects({ opens: "apart" }, { opens: "restricted" }) });
    await sheet();
    expect(text()).toContain("Part of one of these clients is on a matter you can't open, so these two stay apart.");
    expect(text()).not.toContain("You can merge them");
    expect(button("Merge")!.hasAttribute("disabled")).toBe(true);
    // The other way round it's the one that would go.
    await click(button("Keep this one")!);
    expect(text()).toContain("Part of Quarry Lane Partners is on a matter you can't open. Someone who can open that matter may be able to merge them.");
    expect(text()).not.toContain("You can merge them");
    expect(button("Merge")!.hasAttribute("disabled")).toBe(true);
  });

  it("says when keeping the other one would do", async () => {
    loadMergePreview.mockResolvedValue({ ok: true, preview: withEffects({ opens: "walled" }) });
    await sheet();
    expect(text()).toContain("You can merge them if you keep Quarry Lane instead.");
    expect(button("Merge")!.hasAttribute("disabled")).toBe(true);
    await click(button("Keep this one")!);
    expect(text()).not.toContain("kept out of one of these clients");
    expect(button("Merge")!.hasAttribute("disabled")).toBe(false);
  });

  it("opens on a database that can't say what a merge would change yet, and leaves out what that one doesn't do", async () => {
    const [kept, other] = PREVIEW.sides;
    loadMergePreview.mockResolvedValue({ ok: true, preview: { ...PREVIEW, sides: [kept, { ...other, counts: { ...other.counts, rates: 1 } }], effects: null } });
    await sheet();
    expect(text()).not.toContain("have a rate for someone");
    expect(button("Merge")!.hasAttribute("disabled")).toBe(false);
  });

  it("won't merge for someone who may not, and says who may", async () => {
    loadMergePreview.mockResolvedValue({ ok: true, preview: { ...PREVIEW, canMerge: false } });
    await sheet();
    expect(text()).toContain("Only the firm's owners, admins and attorneys merge records.");
    expect(button("Merge")!.hasAttribute("disabled")).toBe(true);
  });
});

describe("Manage duplicates", () => {
  const list = () => show(<DuplicatesList object="client" pairs={[PAIR]} limited={false} timeZone="America/New_York" />);

  it("lists each pair with why it was suggested", async () => {
    await list();
    expect(text()).toContain("1 pair of clients may be duplicates.");
    const row = document.querySelector("tbody tr")!.textContent;
    expect(row).toContain("Quarry Lane Partners");
    expect(row).toContain("Same name, Same website");
    expect(document.querySelector(`a[href="/clients/${OTHER_ID}"]`)?.textContent).toBe("Quarry Lane");
  });

  it("takes a pair out with Not duplicates, and puts it back with Undo", async () => {
    dismissDuplicate.mockResolvedValue({ ok: true });
    undoDismissDuplicate.mockResolvedValue({ ok: true });
    await list();
    await click(button("Not duplicates")!);
    expect(dismissDuplicate).toHaveBeenCalledWith({ object: "client", a: KEPT_ID, b: OTHER_ID });
    expect(text()).toContain("No duplicates to review");
    const [message, options] = notify.mock.calls[0]!;
    expect(message).toBe("Quarry Lane Partners and Quarry Lane marked as not duplicates");
    expect(options.undo.done).toBe("Back in the list");

    let undone = false;
    await act(async () => {
      undone = await options.undo.run();
    });
    expect(undone).toBe(true);
    expect(undoDismissDuplicate).toHaveBeenCalledWith({ object: "client", a: KEPT_ID, b: OTHER_ID });
    expect(document.querySelectorAll("tbody tr")).toHaveLength(1);
  });

  it("puts a pair back and says so when Not duplicates is refused", async () => {
    dismissDuplicate.mockResolvedValue({ ok: false, message: "One of these records was deleted or merged a moment ago." });
    await list();
    await click(button("Not duplicates")!);
    expect(document.querySelectorAll("tbody tr")).toHaveLength(1);
    expect(notify).toHaveBeenCalledWith("One of these records was deleted or merged a moment ago.", { tone: "danger" });
  });

  it("drops a pair once it's merged from Review", async () => {
    mergeRecords.mockResolvedValue({ ok: true, moved: {} });
    await list();
    await click(button("Review")!);
    await click(button("Merge")!);
    expect(text()).toContain("No duplicates to review");
    expect(refresh).toHaveBeenCalled();
  });
});

describe("a merge on the timeline", () => {
  const item = (role: "kept" | "merged", other: { object: "client"; id: string; name: string }): TimelineItem => ({
    kind: "merge",
    id: other.id,
    at: "2026-12-13T15:00:00.000Z",
    matterId: null,
    matterNumber: null,
    personId: null,
    personName: null,
    byId: null,
    by: "Sam Reyes",
    role,
    other,
    moved: role === "kept" ? { matters: 1, people: 0, activities: 2 } : {},
  });
  // A client's record and preview give their cards no subject: the card links the other record without one.
  const card = (on: string | null, merge: TimelineItem) =>
    show(
      on ? (
        <TimelineSubject.Provider value={{ object: "client", id: on }}>
          <TimelineCard item={merge} timeZone="America/New_York" />
        </TimelineSubject.Provider>
      ) : (
        <TimelineCard item={merge} timeZone="America/New_York" />
      ),
    );

  it("says on the kept record which record was merged into it, by whom, and what moved", async () => {
    await card(null, item("kept", { object: "client", id: OTHER_ID, name: "Quarry Lane" }));
    const article = document.querySelector("article")!;
    expect(article.querySelector("header p")!.textContent).toBe("Merged by Sam Reyes");
    expect(article.textContent).toContain("Quarry Lane was merged into this record");
    expect(article.textContent).toContain("Moved here: 1 matter and 2 notes, calls and meetings");
    expect(article.querySelector(`a[href="/clients/${OTHER_ID}"]`)?.textContent).toBe("Quarry Lane");
  });

  it("says on the merged record which record it went into", async () => {
    await card(OTHER_ID, item("merged", { object: "client", id: KEPT_ID, name: "Quarry Lane Partners" }));
    const article = document.querySelector("article")!;
    expect(article.textContent).toContain("Merged into Quarry Lane Partners");
    expect(article.querySelector(`a[href="/clients/${KEPT_ID}"]`)?.textContent).toBe("Quarry Lane Partners");
  });
});
