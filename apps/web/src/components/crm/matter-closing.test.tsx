// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { CheckKind, ClosingCheck, PastClosing } from "@/lib/closing";
import type { MatterClosing } from "@/server/crm/closing";

/*
 * A matter's closing page: what's left comes first with where to deal with it, Close matter waits for all of it, a
 * lawyer leaves something open with a reason, and a closed matter says how it closed.
 */

const notify = vi.fn();
const actions = {
  answerClosingCheck: vi.fn(async () => ({ ok: true })),
  closeMatter: vi.fn(async () => ({ ok: true })),
  giveClosingCheck: vi.fn(async () => ({ ok: true })),
  reopenMatter: vi.fn(async () => ({ ok: true })),
};
vi.mock("@/app/(paper)/(app)/matters/[id]/closing/actions", () => actions);
vi.mock("@/components/shell/shell-context", () => ({ useShell: () => ({ notify }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

const { ClosingNotYet, MatterClosingView } = await import("./matter-closing");

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => vi.clearAllMocks());

let root: Root | null = null;
let host: HTMLDivElement;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
});
const MATTER = "00000000-0000-4000-8000-0000000000a1";
const DANA = "00000000-0000-4000-8000-0000000000e1";
const PRIYA = "00000000-0000-4000-8000-0000000000e3";
const check = (kind: CheckKind, over: Partial<ClosingCheck> = {}): ClosingCheck => ({
  kind,
  byHand: ["held_money", "closing_letter", "originals"].includes(kind),
  state: "clear",
  open: 0,
  new: 0,
  hidden: 0,
  seen: `mark-${kind}`,
  groups: [],
  items: [],
  answers: [],
  owner: { id: DANA, name: "Dana Okafor" },
  ...over,
});
const ANSWER = { note: null, by: "Dana Okafor", at: "2026-12-24T15:00:00Z" };
const TASKS = check("tasks", {
  state: "open",
  open: 8,
  new: 8,
  items: ["a", "b", "c", "d", "e", "f", "g", "h"].map((id) => ({ id, label: `Task ${id}`, state: null, at: "2026-12-20T15:00:00Z", day: null, cents: null, covered: false })),
});
const page = (over: Partial<MatterClosing> = {}): MatterClosing => ({
  matter: { id: MATTER, number: "2026-0001", name: "Harbor lease", status: "open" },
  client: { id: "00000000-0000-4000-8000-0000000000c1", name: "Harbor Co" },
  closedOn: null,
  wasOpen: true,
  mayClose: true,
  people: [
    { id: DANA, name: "Dana Okafor" },
    { id: PRIYA, name: "Priya Shah" },
  ],
  checks: [TASKS, check("dates"), check("held_money", { state: "open" }), check("originals", { state: "done", answers: [{ ...ANSWER, answer: "done" }] })],
  history: [],
  ...over,
});
function show(data: MatterClosing, viewerId = DANA) {
  if (!root) {
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  }
  act(() =>
    root!.render(
      <TooltipProvider>
        <MatterClosingView data={data} viewerId={viewerId} timeZone="America/New_York" now="2026-12-25T15:00:00.000Z" />
      </TooltipProvider>,
    ),
  );
}
const buttons = () => [...document.querySelectorAll("button")];
const button = (name: string) => buttons().find((b) => (b.getAttribute("aria-label") ?? b.textContent) === name)!;
const press = (b: HTMLElement) => act(async () => b.click());
async function type(text: string) {
  const box = document.querySelector("textarea")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(box, text);
    box.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("the list", () => {
  it("puts what's left first, each with where to deal with it, and waits to close", () => {
    show(page());
    const [left, settled] = [...host.querySelectorAll("section")];
    expect([...left!.querySelectorAll("h3")].map((h) => h.textContent)).toEqual(["8 open tasks", "Money held for this matter"]);
    // The first six, and the rest when asked.
    expect([...left!.querySelectorAll("a")].map((a) => [a.textContent, a.getAttribute("href")])).toEqual(["a", "b", "c", "d", "e", "f"].map((id) => [`Task ${id}`, `/matters/${MATTER}`]));
    expect(left!.textContent).toContain("Was due Dec 20");
    const rest = button("Show all 8: 8 open tasks");
    expect(rest.getAttribute("aria-expanded")).toBe("false");
    act(() => rest.click());
    expect(left!.querySelectorAll("a")).toHaveLength(8);
    expect(button("Show less of 8 open tasks").getAttribute("aria-expanded")).toBe("true");
    expect(settled!.textContent).toContain("No dates or deadlines left");
    expect(settled!.textContent).toContain("Originals are returnedDana Okafor, Dec 24, 2026");
    expect(button("Close matter").disabled).toBe(true);
    expect(host.querySelector('p[role="status"]')!.textContent).toBe("2 things left");
  });

  it("closes once everything is settled", async () => {
    show(page({ checks: [check("tasks"), check("held_money", { state: "done", answers: [{ ...ANSWER, answer: "done" }] })] }));
    expect(host.querySelector('p[role="status"]')!.textContent).toBe("Everything is settled.");
    await press(button("Close matter"));
    expect(actions.closeMatter).toHaveBeenCalledWith(MATTER);
    expect(notify).toHaveBeenCalledWith("Matter closed");
  });

  it("leaves something open with a reason, for all of what the question lists", async () => {
    show(page());
    await press(button("Leave open… 8 open tasks"));
    const dialog = document.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain("Close with 8 open tasks?");
    // All eight, not the page's six, in a box the keyboard can scroll.
    expect([...dialog.querySelectorAll("li")].map((l) => l.textContent)).toEqual(["a", "b", "c", "d", "e", "f", "g", "h"].map((id) => `Task ${id} · Was due Dec 20`));
    expect(dialog.querySelector('[role="group"][tabindex="0"]')!.getAttribute("aria-label")).toBe("What stays open");
    expect(document.activeElement?.tagName).toBe("TEXTAREA");
    expect(button("Leave open").disabled).toBe(true);
    await type("  The client has their file ");
    await press(button("Leave open"));
    expect(actions.answerClosingCheck).toHaveBeenCalledWith({ matterId: MATTER, kind: "tasks", answer: "exception", why: "The client has their file", seen: "mark-tasks" });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("takes a person's answer, or why there is none, and takes it back", async () => {
    show(page());
    await press(button("None is held: Money held for this matter"));
    expect(actions.answerClosingCheck).toHaveBeenLastCalledWith(expect.objectContaining({ kind: "held_money", answer: "done" }));
    await press(button("Some is held… Money held for this matter"));
    await type("Refund going out on Monday");
    await press(button("Save"));
    expect(actions.answerClosingCheck).toHaveBeenLastCalledWith(expect.objectContaining({ kind: "held_money", answer: "not_needed", why: "Refund going out on Monday" }));
    await press(button("Take back: Originals are returned"));
    expect(actions.answerClosingCheck).toHaveBeenLastCalledWith({ matterId: MATTER, kind: "originals", answer: "taken_back" });
  });

  it("offers nothing to someone who may not close it but the answer to a check that's theirs", () => {
    show(page({ mayClose: false, people: [], checks: [TASKS, check("held_money", { state: "open" }), check("originals", { state: "open", owner: { id: PRIYA, name: "Priya Shah" } })] }), PRIYA);
    // They can still read the whole list.
    expect(buttons().map((b) => b.getAttribute("aria-label") ?? b.textContent)).toEqual(["Show all 8: 8 open tasks", "They're returned: The client's original documents"]);
    expect(host.textContent).toContain("A lawyer on this matter closes it.");
  });

  it("says what the reader can't open is there, and who has to deal with it", () => {
    show(
      page({
        checks: [
          check("tasks", { state: "open", open: 1, new: 1, hidden: 1 }),
          check("dates", { state: "open", open: 1, new: 1, hidden: 1 }),
          check("waiting", { state: "open", open: 2, new: 2, hidden: 2 }),
          check("cover", { state: "open", open: 1, new: 1, hidden: 1 }),
          check("billing", { state: "open", open: null, new: null, hidden: null }),
        ],
      }),
    );
    expect(host.textContent).toContain("One is for a colleague to finish.");
    expect(host.textContent).toContain("2 are for colleagues to settle.");
    expect(host.textContent).toContain("One is private to a colleague, who has to finish it or take it off this matter.");
    expect(host.textContent).toContain("Whoever is being covered for, or an admin, has to end it.");
    expect(host.textContent).toContain("Billing isn't settled");
    expect(host.textContent).toContain("Someone who sees billing settles this.");
    // Nothing they can see, so nothing they can leave open.
    expect(buttons().some((b) => b.textContent === "Leave open…")).toBe(false);
    show(page({ checks: [check("tasks", { state: "open", open: 3, new: 3, hidden: 3 }), check("waiting", { state: "open", open: 1, new: 1, hidden: 1 })] }));
    expect(host.textContent).toContain("3 are for colleagues to finish.");
    expect(host.textContent).toContain("One is for a colleague to settle.");
    // That there's a contact somewhere they can't look would tell them of the wall.
    expect(host.textContent).not.toMatch(/contact|access/);
  });

  it("lets a lawyer leave open what nobody is left to settle, with no link to it", () => {
    const label = "A private event of someone who can't open this matter any more";
    show(page({ checks: [check("dates", { state: "open", open: 1, new: 1, items: [{ id: null, label, state: null, at: null, day: null, cents: null, covered: false }] })] }));
    expect(host.querySelector('section a')).toBeNull();
    expect(host.textContent).toContain(label);
    expect(button("Leave open… 1 date or deadline left")).toBeDefined();
  });

  it("takes the keyboard to what's left once the button pressed is gone", async () => {
    show(page());
    button("None is held: Money held for this matter").focus();
    await press(button("None is held: Money held for this matter"));
    act(() => (document.activeElement as HTMLElement).blur());
    show(page({ checks: [TASKS, check("held_money", { state: "done", answers: [{ ...ANSWER, answer: "done" }] })] }));
    expect(document.activeElement?.textContent).toBe("Left to settle");
  });
});

describe("a closed matter", () => {
  const closing: PastClosing = {
    version: 2,
    state: "closed",
    closedAt: "2026-12-24T20:00:00Z",
    closedBy: "Dana Okafor",
    outcome: [
      { kind: "tasks", state: "excepted", open: 2, left: ["Send the file"], answers: [{ answer: "exception", note: "They have it", by: "Dana Okafor", at: ANSWER.at }] },
      { kind: "billing", state: "excepted", open: null, left: [], answers: [{ answer: "exception", note: null, by: "Dana Okafor", at: ANSWER.at }] },
    ],
    reopenedAt: null,
    reopenedBy: null,
    reopenReason: null,
  };
  const earlier: PastClosing = { ...closing, version: 1, state: "reopened", closedAt: "2026-11-02T20:00:00Z", reopenedAt: "2026-11-20T20:00:00Z", reopenedBy: "Dana Okafor", reopenReason: "They appealed" };
  const closed = (over: Partial<MatterClosing> = {}) => page({ matter: { ...page().matter, status: "closed" }, closedOn: "2026-12-24", checks: [], history: [closing, earlier], ...over });

  it("says how it closed, what was left open and why, and what happened before", () => {
    show(closed());
    expect(host.querySelector("h1")!.textContent).toBe("This matter is closed");
    const text = host.textContent!;
    expect(text).toContain("Dana Okafor closed it on Dec 24, 2026.");
    // One was about somebody not everyone here has access to, so it's only counted.
    expect(text).toContain("2 open tasks, left openSend the file; and 1 more“They have it” Dana Okafor");
    expect(text).toContain("Billing isn't settled, and left so");
    expect(text).toContain("Closed on Nov 2, 2026 by Dana Okafor, and reopened on Nov 20, 2026 by Dana Okafor.“They appealed”");
  });

  it("opens again with a reason, for a lawyer", async () => {
    show(closed());
    await press(button("Reopen matter…"));
    await type("New evidence came in");
    await press(button("Reopen matter"));
    expect(actions.reopenMatter).toHaveBeenCalledWith(MATTER, "New evidence came in");
    show(closed({ mayClose: false }));
    expect(button("Reopen matter…")).toBeUndefined();
  });

  it("knows only the day for one closed before there was a list", () => {
    show(closed({ history: [] }));
    expect(host.textContent).toContain("It closed on Dec 24, 2026, before matters had a closing list.");
  });

  it("promises the stage its work was in only when that was kept", async () => {
    show(closed());
    await press(button("Reopen matter…"));
    expect(document.querySelector('[role="dialog"]')!.textContent).toContain("It goes back to the stage its work was in, and its channel in Messages opens again.");
    await press(button("Cancel"));
    show(closed({ history: [] }));
    await press(button("Reopen matter…"));
    expect(document.querySelector('[role="dialog"]')!.textContent).toContain("Its work starts again at the first stage, and its channel");
  });

  it("sends a lead that was turned down back to its record: there's nothing to reopen", () => {
    show(closed({ history: [], wasOpen: false }));
    expect(host.textContent).toContain("It closed on Dec 24, 2026 without ever being open. To take it up again, move it to another stage on its record.");
    expect(button("Reopen matter…")).toBeUndefined();
  });

  it("takes the keyboard to the new title when it closes", () => {
    show(page());
    show(closed());
    expect(document.activeElement?.textContent).toBe("This matter is closed");
  });
});

it("says there's nothing to close on a matter that never opened, and that the page is on its way before its migration", () => {
  show(page({ matter: { ...page().matter, status: "intake" }, checks: [] }));
  expect(host.textContent).toContain("This matter isn't open yet, so there's nothing to close.");
  act(() => root!.render(<ClosingNotYet matterId={MATTER} />));
  expect(host.textContent).toContain("Spector is being updated.");
  expect(host.querySelector("a")!.getAttribute("href")).toBe(`/matters/${MATTER}`);
});
