// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import { DropdownChoices } from "./dropdown-choices";

/*
 * A dropdown's choices beside the text (Agreements, slice 11): one line each; Enter adds one under the line you're
 * on, Backspace on an empty one removes it, ⌥↑ / ⌥↓ reorder, a repeat is flagged and not kept twice. The harness
 * holds the choices as the field's node does, so each change comes back as the editor would send it.
 */

let root: Root | null = null;
let host: HTMLDivElement;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
});

function Harness({ initial, onChange }: { initial: string[] | null; onChange: (next: string[] | null) => void }) {
  const [choices, setChoices] = useState(initial);
  return (
    <>
      <DropdownChoices
        choices={choices}
        onChange={(next) => {
          onChange(next);
          setChoices(next);
        }}
      />
      {/* Undo in the editor, or the chat, changing the choices while the panel is open. */}
      <button type="button" onClick={() => setChoices(["Yearly"])}>
        change outside
      </button>
    </>
  );
}

function render(initial: string[] | null) {
  const onChange = vi.fn();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <TooltipProvider>
        <Harness initial={initial} onChange={onChange} />
      </TooltipProvider>,
    ),
  );
  return onChange;
}

const inputs = () => [...document.querySelectorAll<HTMLInputElement>('input[aria-label^="Choice "]')];
const values = () => inputs().map((i) => i.value);
const button = (name: string) => [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === name || b.getAttribute("aria-label") === name);
const type = (el: HTMLInputElement, value: string) =>
  act(() => {
    el.focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
const press = (el: HTMLInputElement, key: string, init: KeyboardEventInit = {}) =>
  act(() => {
    el.focus();
    el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }));
  });
const leave = (el: HTMLInputElement) =>
  act(() => {
    el.focus();
    el.blur();
  });

describe("a dropdown's choices", () => {
  it("are listed one a line, and a renamed one is kept on leaving it", () => {
    const onChange = render(["Monthly", "Quarterly"]);
    expect(values()).toEqual(["Monthly", "Quarterly"]);
    expect(host.textContent).toContain("2 of 25");
    type(inputs()[1]!, "Every quarter");
    expect(onChange).not.toHaveBeenCalled();
    leave(inputs()[1]!);
    expect(onChange).toHaveBeenLastCalledWith(["Monthly", "Every quarter"]);
  });

  it("Enter adds one under the line you're on and moves there; Backspace on it, empty, takes it away", () => {
    const onChange = render(["Monthly", "Quarterly"]);
    press(inputs()[0]!, "Enter");
    expect(values()).toEqual(["Monthly", "", "Quarterly"]);
    expect(document.activeElement).toBe(inputs()[1]);
    // An empty line isn't a choice: nothing changed yet.
    expect(onChange).not.toHaveBeenCalled();
    press(inputs()[1]!, "Backspace");
    expect(values()).toEqual(["Monthly", "Quarterly"]);
    expect(document.activeElement).toBe(inputs()[0]);

    press(inputs()[1]!, "Enter");
    type(inputs()[2]!, "Annually");
    leave(inputs()[2]!);
    expect(onChange).toHaveBeenLastCalledWith(["Monthly", "Quarterly", "Annually"]);
  });

  it("a repeat is flagged and not kept twice, and Enter on it adds nothing", () => {
    const onChange = render(["Monthly", "Quarterly"]);
    type(inputs()[1]!, " monthly");
    press(inputs()[1]!, "Enter");
    expect(values()).toHaveLength(2);
    expect(document.querySelector('[role="alert"]')?.textContent).toBe("“monthly” is already a choice.");
    expect(inputs()[1]!.getAttribute("aria-invalid")).toBe("true");
    leave(inputs()[1]!);
    expect(onChange).toHaveBeenLastCalledWith(["Monthly"]);
    // Typing again clears the flag.
    type(inputs()[1]!, "Weekly");
    expect(document.querySelector('[role="alert"]')).toBeNull();
  });

  it("⌥↓ and ⌥↑ move a choice, ↑ and ↓ move between them", () => {
    const onChange = render(["Monthly", "Quarterly", "Annually"]);
    press(inputs()[0]!, "ArrowDown", { altKey: true });
    expect(onChange).toHaveBeenLastCalledWith(["Quarterly", "Monthly", "Annually"]);
    expect(document.activeElement).toBe(inputs()[1]);
    press(inputs()[1]!, "ArrowDown");
    expect(document.activeElement).toBe(inputs()[2]);
    press(inputs()[2]!, "ArrowUp", { altKey: true });
    expect(onChange).toHaveBeenLastCalledWith(["Quarterly", "Annually", "Monthly"]);
    // The first can't go higher.
    onChange.mockClear();
    press(inputs()[0]!, "ArrowUp", { altKey: true });
    expect(onChange).not.toHaveBeenCalled();
  });

  it("a choice is removed by its button, named for it", () => {
    const onChange = render(["Monthly", "Quarterly"]);
    act(() => button("Remove Monthly")!.click());
    expect(values()).toEqual(["Quarterly"]);
    expect(onChange).toHaveBeenLastCalledWith(["Quarterly"]);
  });

  it("with none, the signer types an answer, and the first choice written makes it a list", () => {
    const onChange = render(null);
    expect(values()).toEqual([""]);
    expect(host.textContent).toContain("With no choices, the signer types an answer.");
    expect((button("Remove choice 1") as HTMLButtonElement).disabled).toBe(true);
    type(inputs()[0]!, "Yes");
    leave(inputs()[0]!);
    expect(onChange).toHaveBeenLastCalledWith(["Yes"]);
    expect(host.textContent).toContain("Enter adds a choice");
  });

  it("follows a change made elsewhere while it's open, and forgets a repeat it had flagged", () => {
    render(["Monthly", "Quarterly"]);
    type(inputs()[1]!, "monthly");
    leave(inputs()[1]!);
    expect(document.querySelector('[role="alert"]')).not.toBeNull();
    act(() => button("change outside")!.click());
    expect(values()).toEqual(["Yearly"]);
    expect(document.querySelector('[role="alert"]')).toBeNull();
  });

  it("Enter that ends a composition (a Japanese or Chinese input method) adds nothing", () => {
    const onChange = render(["Monthly"]);
    const el = inputs()[0]!;
    act(() => {
      el.focus();
      const e = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
      Object.defineProperty(e, "isComposing", { value: true });
      el.dispatchEvent(e);
    });
    expect(values()).toEqual(["Monthly"]);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("holds 25 at most", () => {
    render(Array.from({ length: 25 }, (_, n) => `Choice ${n + 1}`));
    expect((button("Add a choice") as HTMLButtonElement).disabled).toBe(true);
    expect(host.textContent).toContain("Up to 25");
    press(inputs()[24]!, "Enter");
    expect(inputs()).toHaveLength(25);
  });
});
