// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { EditableStage, EditableStages, StagesSaved } from "@/app/(paper)/(app)/matters/stage-actions";
import { TooltipProvider } from "@/components/ui";

/* Edit stages: a removed stage's matters, and what's said of a stage they can't go to. */

const actions = { stagesToEdit: vi.fn(), saveStages: vi.fn() };
vi.mock("@/app/(paper)/(app)/matters/stage-actions", () => actions);
const notify = vi.fn();
vi.mock("../shell/shell-context", () => ({ useShell: () => ({ notify }) }));
vi.mock("./properties", () => ({ useAnnounce: () => () => {} }));

const { StageEditor } = await import("./stage-editor");

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
});

const stage = (id: string, name: string, kind: EditableStage["kind"], matters = 0): EditableStage => ({ id, name, kind, stalledAfterDays: null, required: [], matters });
const INTAKE: EditableStages = {
  pipeline: { id: "p1", name: "Intake", kind: "intake" },
  updatedAt: "2026-12-25T15:00:00Z",
  stages: [stage("s-new", "New lead", "active"), stage("s-engaged", "Engagement", "active", 3), stage("s-open", "Open", "open"), stage("s-closed", "Closed", "closed")],
};
const onClose = vi.fn();
let root: Root;
beforeEach(async () => {
  actions.stagesToEdit.mockResolvedValue(INTAKE);
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root.render(
      <TooltipProvider>
        <StageEditor pipeline={INTAKE.pipeline} timeZone="America/New_York" onClose={onClose} />
      </TooltipProvider>,
    ),
  );
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.resetAllMocks();
});

const click = (name: string) => act(async () => [...document.querySelectorAll<HTMLElement>("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent) === name)!.click());
const key = (el: Element, k: string) => act(async () => void el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true })));
const where = () => document.querySelector<HTMLElement>(`[role="combobox"][aria-label="Where Engagement's matters go"]`)!;
const choose = async (name: string) => {
  await key(where(), "Enter");
  await key([...document.querySelectorAll('[role="option"]')].find((o) => o.textContent === name)!, "Enter");
};
/** What the question's note says is wrong with the stage picked. */
const wrong = () => document.getElementById(where().getAttribute("aria-describedby") ?? "")?.textContent ?? null;

it("says which of a removed stage's matters can't go to Closed, and saves once they go somewhere else", async () => {
  const wasOpen = (matters: number): StagesSaved => ({ ok: false, reason: "was_open", id: "s-engaged", stage: "Engagement", matters });
  actions.saveStages.mockResolvedValueOnce(wasOpen(1)).mockResolvedValueOnce(wasOpen(2)).mockResolvedValueOnce({ ok: true });
  await click("Remove Engagement");
  await choose("Closed");
  await click("Save");
  expect(actions.saveStages).toHaveBeenLastCalledWith(expect.objectContaining({ moves: { "s-engaged": "s-closed" } }));
  expect(wrong()).toBe("1 matter in Engagement was open before, so it closes from its own page. Choose another stage.");
  await click("Save");
  expect(wrong()).toBe("2 matters in Engagement were open before, so each closes from its own page. Choose another stage.");
  expect(onClose).not.toHaveBeenCalled();

  await choose("New lead");
  expect(wrong()).toBeNull();
  await click("Save");
  expect(actions.saveStages).toHaveBeenLastCalledWith(expect.objectContaining({ moves: { "s-engaged": "s-new" } }));
  expect(onClose).toHaveBeenCalledOnce();
});
