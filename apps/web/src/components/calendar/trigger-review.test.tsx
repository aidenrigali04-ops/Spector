// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const { TriggerReview } = await import("./trigger-review");
type Props = Parameters<typeof TriggerReview>[0];

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

let root: Root | undefined;
let host: HTMLDivElement;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  host?.remove();
});

const MOVES: Props["moves"] = [
  { id: "d2", title: "Expert disclosure due", from: "2026-12-07", to: "2026-12-10", rolled: false, canMove: true, who: "Dana Okafor" },
  { id: "d3", title: "Note of issue due", from: "2026-12-21", to: "2026-12-28", rolled: true, canMove: true, who: "Dana Okafor" },
  { id: "d4", title: "Ridgeway: reply due", from: "2026-12-11", to: "2026-12-14", rolled: false, canMove: false, who: "Sam Reyes" },
];

async function open(props: Partial<Props> = {}) {
  const onSave = vi.fn();
  const onCancel = vi.fn();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root!.render(<TriggerReview open trigger={{ name: "Preliminary conference order", from: "2026-11-24", to: "2026-11-27" }} moves={MOVES} onSave={onSave} onCancel={onCancel} {...props} />),
  );
  const dialog = document.querySelector<HTMLElement>("[role='dialog']")!;
  const row = (title: string) => [...dialog.querySelectorAll<HTMLElement>("li")].find((li) => li.textContent!.includes(title))!;
  const box = (title: string) => row(title).querySelector<HTMLButtonElement>("[role='checkbox']")!;
  const button = (name: string) => [...dialog.querySelectorAll("button")].find((b) => b.textContent === name);
  return { dialog, row, box, button, onSave, onCancel };
}

describe("TriggerReview", () => {
  it("asks first, and says how the trigger moved", async () => {
    const { dialog } = await open();
    expect(dialog.textContent).toContain("Move the deadlines on this trigger?");
    expect(dialog.textContent).toContain("Preliminary conference order moves from Tue, Nov 24 to Fri, Nov 27, 2026.");
  });

  it("lists each deadline with its old and new date, ticked, and says when the weekend moved it", async () => {
    const { row, box } = await open();
    expect(row("Expert disclosure due").textContent).toContain("Mon, Dec 7 to Thu, Dec 10");
    expect(box("Expert disclosure due").getAttribute("aria-checked")).toBe("true");
    expect(row("Note of issue due").textContent).toContain("Mon, Dec 21 to Mon, Dec 28");
    expect(row("Note of issue due").textContent).toContain("Moved off the weekend");
    expect(row("Expert disclosure due").textContent).not.toContain("weekend");
  });

  it("lists a deadline the person can't move unticked, with who can", async () => {
    const { row, box } = await open();
    expect(box("Ridgeway: reply due").getAttribute("aria-checked")).toBe("false");
    expect(box("Ridgeway: reply due").disabled).toBe(true);
    expect(row("Ridgeway: reply due").textContent).toContain("Ask Sam Reyes to move it");
  });

  it("moves the ticked deadlines with this one, and counts them on the button", async () => {
    const { box, button, onSave } = await open();
    expect(button("Move 2 deadlines")).toBeDefined();
    await act(async () => box("Note of issue due").click());
    expect(button("Move 1 deadline")).toBeDefined();
    await act(async () => button("Move 1 deadline")!.click());
    expect(onSave).toHaveBeenCalledWith(["d2"]);
  });

  it("saves only this one, and leaves Move off when nothing is ticked", async () => {
    const { box, button, onSave } = await open();
    await act(async () => box("Expert disclosure due").click());
    await act(async () => box("Note of issue due").click());
    expect(button("Move 0 deadlines")).toBeUndefined();
    expect(button("Move deadlines")!.disabled).toBe(true);
    await act(async () => button("Only this one")!.click());
    expect(onSave).toHaveBeenCalledWith([]);
  });

  it("goes back to the editor from Esc, saving nothing", async () => {
    const { onCancel, onSave } = await open();
    await act(async () => void document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(onCancel).toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
  });
});
