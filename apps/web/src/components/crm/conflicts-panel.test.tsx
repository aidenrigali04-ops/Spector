// @vitest-environment jsdom
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { ConflictRecheck, MatterConflictHit, MatterDetail } from "@/server/crm/matter-record";
import { ConflictsPanel } from "./conflicts-panel";

// Hidden hits offer "Ask for access" (access-ui.tsx), which reads the router and the shell.
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/matters" }));
vi.mock("@/components/shell/shell-context", () => ({ useShell: () => ({ notify: vi.fn(), openRecord: vi.fn() }) }));

// The panel follows the walls the database holds: a reader who can't see every party neither searches nor
// clears, and one who can't see every hit doesn't clear. Hidden hits still count, as the board's card does.

const HIT: MatterConflictHit = {
  kind: "client",
  id: "00000000-0000-4000-8000-0000000000c1",
  name: "Loud Signs",
  status: "lead",
  role: null,
  matter: null,
  deleted: false,
  removed: false,
  query: "Loud Corp",
  as: "related_party",
};

const MATTER: MatterDetail = {
  id: "00000000-0000-4000-8000-0000000000a1",
  number: "2026-0001",
  name: "Harbor lease",
  status: "intake",
  access: "open",
  practiceArea: null,
  jurisdiction: null,
  feeTerms: null,
  leadId: null,
  leadName: null,
  originatingId: null,
  originatingName: null,
  engagementStatus: "not_sent",
  conflictsStatus: "in_review",
  conflictsCheckedAt: "2026-12-08T15:00:00.000Z",
  conflictsHits: [HIT],
  conflictsHidden: 0,
  seesEveryParty: true,
  conflictsStale: false,
  conflictsOnHold: false,
  conflictsReviewers: ["Dana Whitfield"],
  conflictRechecks: [],
  intakeStageId: "00000000-0000-4000-8000-0000000000b1",
  intakeEnteredAt: "2026-12-08T15:00:00.000Z",
  workStageId: null,
  workEnteredAt: null,
  openedOn: null,
  closedOn: null,
  createdAt: "2026-12-08T15:00:00.000Z",
  lastActivityAt: null,
  deleted: null,
};

function render(change: Partial<MatterDetail>) {
  const root = document.createElement("div");
  root.innerHTML = renderToString(
    <TooltipProvider>
      <ConflictsPanel matter={{ ...MATTER, ...change }} choices={{ attorneys: [], practices: [] }} timeZone="America/New_York" />
    </TooltipProvider>,
  );
  const buttons = [...root.querySelectorAll("[data-conflicts-actions] button")].map((b) => b.textContent?.trim());
  return { text: root.textContent ?? "", buttons };
}

describe("the conflicts panel", () => {
  it("offers the search and the decision to someone who sees every party and every hit", () => {
    const { text, buttons } = render({});
    expect(buttons).toEqual(["Mark cleared", "Mark conflict", "Search again"]);
    expect(text).toContain("1 possible conflict");
    expect(text).not.toContain("behind a wall");
    expect(text).not.toContain("Ask for access");
  });

  it("counts the hits behind a wall, and leaves searching again and clearing to someone who can see them", () => {
    const { text, buttons } = render({ conflictsHidden: 2 });
    // A search that can't see them would wipe them: the database refuses it, so it isn't offered.
    expect(buttons).toEqual(["Mark conflict"]);
    expect(text).toContain("3 possible conflicts");
    expect(text).toContain("2 more are on records behind a wall you're not on. Someone who can see them searches again and clears conflicts.");
    // ... and they can ask those matters' leads to let them in.
    expect(text).toContain("Ask for access");
  });

  it("asks someone who can see the hidden hits to search again when parties changed", () => {
    const { text, buttons } = render({ conflictsHidden: 1, conflictsStale: true });
    expect(buttons).toEqual(["Mark conflict"]);
    expect(text).toContain("Parties or their names changed after the last search. Someone who can see everything it found searches again before conflicts can be cleared.");
    expect(text).not.toContain("Search again before clearing");
  });

  it("lists what an earlier search found under that, not under a name", () => {
    const { text } = render({ conflictsHits: [HIT, { ...HIT, id: "00000000-0000-4000-8000-0000000000c2", name: "Granite Quarry", query: "", as: "earlier" }] });
    expect(text).toContain("2 possible conflicts");
    expect(text).toContain("Found by an earlier search");
  });

  it("says so when every hit is behind a wall", () => {
    const { text } = render({ conflictsHits: [], conflictsHidden: 1 });
    expect(text).toContain("1 possible conflict");
    expect(text).toContain("It's on records behind a wall you're not on.");
  });

  it("neither searches nor clears for someone who can't see every party, and says who does", () => {
    const { text, buttons } = render({ seesEveryParty: false, conflictsHidden: 2 });
    expect(buttons).toEqual(["Mark conflict"]);
    expect(text).toContain("A party on this matter is behind a wall you're not on. Someone who can see every party runs its conflict search and clears it.");
    // The hidden hits are counted, without a second note on who clears.
    expect(text).toContain("2 more are on records behind a wall you're not on.");
    expect(text).not.toContain("Someone who can see them clears");
  });

  it("tells someone outside the wall that the search waits for someone inside it", () => {
    const { text, buttons } = render({ seesEveryParty: false, conflictsStale: true });
    expect(buttons).toEqual(["Mark conflict"]);
    expect(text).toContain("Parties or their names changed after the last search, and one is behind a wall you're not on.");
    expect(text).not.toContain("Search again before clearing");
  });

  it("asks for a search before clearing when parties changed, to someone who can run it", () => {
    const { text, buttons } = render({ conflictsStale: true });
    expect(buttons).toEqual(["Mark conflict", "Search again"]);
    expect(text).toContain("Parties or their names changed after the last search. Search again before clearing.");
  });

  it("asks only for the search on a matter that's cleared already: a name since doesn't take that back", () => {
    const cleared = { conflictsStatus: "cleared", conflictsStale: true } as const;
    const { text, buttons } = render(cleared);
    expect(buttons).toEqual(["Mark conflict", "Search again"]);
    expect(text).toContain("Parties or their names changed after the last search. Search again.");
    expect(render({ ...cleared, conflictsHidden: 1 }).text).toContain("Someone who can see everything it found searches again.");
    expect(render({ ...cleared, seesEveryParty: false }).text).toContain("Someone who can see every party searches again.");
  });

  it("shows the team the hold and who decides, and nothing of the party", () => {
    const { text } = render({ conflictsStatus: "cleared", conflictsOnHold: true, conflictsStale: true });
    expect(text).toContain("On hold: a party was added after conflicts were cleared. Dana Whitfield decides whether to reopen the check.");
    expect(text).not.toContain("Search again before clearing");
    expect(text).not.toContain("Reopen the check");
  });

  it("asks the reviewer, with what the party matched and both answers side by side", () => {
    const recheck: ConflictRecheck = {
      id: "00000000-0000-4000-8000-0000000000d1",
      status: "open",
      role: "adverse_party",
      createdAt: "2026-12-09T15:00:00.000Z",
      partyName: "John Smith",
      aliases: ["Jack Smith"],
      matches: [{ as: "party", basis: "name", name: "John Smith", role: "adverse_party" }],
      askedBy: "Alex Reyes",
      decidedBy: null,
      decidedAt: null,
      reason: null,
      clearance: { basis: "cleared", decidedAt: "2026-12-08T15:00:00.000Z", decidedBy: "Dana Whitfield", parties: 2 },
    };
    const { text } = render({ conflictsStatus: "cleared", conflictsOnHold: true, conflictsStale: true, conflictRechecks: [recheck] });
    expect(text).toContain("You're asked whether to reopen the check.");
    expect(text).toContain("John Smith, added as adverse party");
    expect(text).toContain("Also known as Jack Smith");
    expect(text).toContain("Shares the same name as John Smith, adverse party.");
    expect(text).toContain("Reopen the check");
    expect(text).toContain("Keep cleared");
  });

  it("says no match isn't a clearance", () => {
    const recheck: ConflictRecheck = {
      id: "00000000-0000-4000-8000-0000000000d2",
      status: "open",
      role: "related_party",
      createdAt: "2026-12-09T15:00:00.000Z",
      partyName: null,
      aliases: [],
      matches: [],
      askedBy: null,
      decidedBy: null,
      decidedAt: null,
      reason: null,
      clearance: null,
    };
    const { text } = render({ conflictsStatus: "cleared", conflictsOnHold: true, conflictRechecks: [recheck] });
    expect(text).toContain("A party you can't see");
    expect(text).toContain("That isn't a clearance");
  });
});
