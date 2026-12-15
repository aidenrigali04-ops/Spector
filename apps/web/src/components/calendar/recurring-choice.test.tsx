// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { TooltipProvider } from "@/components/ui";
import { useRecurringChoice, type ScopeQuestion } from "./recurring-choice";

/*
 * The question a change to a repeating event asks (M2, Slice 4b), as Google Calendar's: this event, this and
 * following events, or all events, as a radio group with OK and Cancel.
 */

let root: Root | null = null;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});

/** Asks the question and says what came back. */
async function ask(question: ScopeQuestion) {
  let ask: ((q: ScopeQuestion) => Promise<unknown>) | null = null;
  function Harness() {
    const [element, run] = useRecurringChoice();
    ask = run;
    return <>{element}</>;
  }
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  act(() =>
    root!.render(
      <TooltipProvider>
        <Harness />
      </TooltipProvider>,
    ),
  );
  let answer: unknown = "unanswered";
  await act(async () => {
    void ask!(question).then((a) => (answer = a));
  });
  return { answer: () => answer };
}

const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const radios = () => [...document.querySelectorAll<HTMLElement>('[role="radio"]')];
const labelOf = (r: HTMLElement) => r.closest("label")?.textContent?.trim();
const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((b) => b.textContent?.trim() === name);

describe("the repeating-event question", () => {
  it("offers this event, this and following, or all events, and sends the one picked", async () => {
    const { answer } = await ask({ title: "Change repeating event", scopes: ["this", "following", "all"] });
    expect(dialog()?.textContent).toContain("Change repeating event");
    expect(radios().map(labelOf)).toEqual(["This event", "This and following events", "All events"]);
    expect(radios()[0]!.getAttribute("aria-checked")).toBe("true");
    await act(async () => radios()[2]!.click());
    await act(async () => button("OK")!.click());
    expect(answer()).toBe("all");
    expect(dialog()).toBeNull();
  });

  it("the first occurrence offers no 'following', and a warning shows under its choice", async () => {
    await ask({ title: "Change repeating event", scopes: ["this", "all"], warn: { all: "Changes to single events in the series will be lost." } });
    expect(radios().map(labelOf)).toEqual(["This event", "All eventsChanges to single events in the series will be lost."]);
  });

  it("Enter answers with the choice, and Cancel or Escape answers nothing", async () => {
    let asked = await ask({ title: "Delete repeating event", scopes: ["this", "following", "all"] });
    await act(async () => radios()[1]!.click());
    await act(async () => radios()[1]!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    expect(asked.answer()).toBe("following");
    act(() => root?.unmount());
    document.body.innerHTML = "";

    asked = await ask({ title: "Delete repeating event", scopes: ["this", "following", "all"] });
    await act(async () => button("Cancel")!.click());
    expect(asked.answer()).toBeNull();
    act(() => root?.unmount());
    document.body.innerHTML = "";

    asked = await ask({ title: "Delete repeating event", scopes: ["this", "following", "all"] });
    await act(async () => dialog()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(asked.answer()).toBeNull();
  });
});
