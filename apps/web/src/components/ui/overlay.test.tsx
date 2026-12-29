// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Button } from "./button";
import { Dialog, Sheet } from "./overlay";

/*
 * Where the keyboard is once a sheet or a dialog closes. Radix gives it back to a trigger; one opened from code has
 * none, and without what overlay.tsx does the keyboard would start again at the top of the page.
 */
let root: Root;
const button = (text: string) => [...document.querySelectorAll("button")].find((b) => b.textContent === text)!;
const settle = () => act(async () => new Promise((done) => setTimeout(done)));
const escape = () => act(async () => void document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
const press = (text: string) =>
  act(async () => {
    button(text).focus();
    button(text).click();
  });
const render = (ui: React.ReactNode) => act(async () => root.render(ui));

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

describe.each([
  ["sheet", Sheet],
  ["dialog", Dialog],
] as const)("a %s that closes", (_name, Overlay) => {
  /** As pages open one: a button elsewhere, and the overlay there only while it's open or all along. */
  function Page({ field = false, always = true, keeps = true, onCloseAutoFocus }: { field?: boolean; always?: boolean; keeps?: boolean; onCloseAutoFocus?: (e: Event) => void }) {
    const [open, setOpen] = useState(false);
    return (
      <>
        {keeps || !open ? <Button onClick={() => setOpen(true)}>Open it</Button> : null}
        <Button>Other</Button>
        {always || open ? (
          <Overlay open={open} onOpenChange={setOpen} title="Expense" onCloseAutoFocus={onCloseAutoFocus}>
            {field ? <input aria-label="Amount" autoFocus /> : <p>Nothing to fill in.</p>}
          </Overlay>
        ) : null}
      </>
    );
  }

  it.each([
    ["with nothing to fill in", {}],
    ["whose first field took the keyboard as it opened", { field: true }],
    ["that's only there while it's open", { field: true, always: false }],
  ])("gives the keyboard back to what opened it: one %s", async (_what, props) => {
    await render(<Page {...props} />);
    for (let i = 0; i < 2; i++) {
      await press("Open it");
      expect(document.querySelector('[role="dialog"]')!.contains(document.activeElement)).toBe(true);
      await escape();
      await settle();
      expect(document.querySelector('[role="dialog"]')).toBeNull();
      expect(document.activeElement).toBe(button("Open it"));
    }
  });

  it("goes nowhere when what opened it is gone", async () => {
    await render(<Page keeps={false} field />);
    await press("Open it");
    await escape();
    await settle();
    expect(document.activeElement).toBe(document.body);
  });

  it("leaves it to the page when the page says where", async () => {
    await render(
      <Page
        field
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          button("Other").focus();
        }}
      />,
    );
    await press("Open it");
    await escape();
    await settle();
    expect(document.activeElement).toBe(button("Other"));
    // Focused by the page without saying so, it's still the page's.
    await render(<Page field onCloseAutoFocus={() => button("Other").focus()} />);
    await press("Open it");
    await escape();
    await settle();
    expect(document.activeElement).toBe(button("Other"));
  });

  it("goes back to its trigger when it has one", async () => {
    await render(
      <Overlay trigger={<Button>Open it</Button>} title="Expense">
        <p>Nothing to fill in.</p>
      </Overlay>,
    );
    await press("Open it");
    await escape();
    await settle();
    expect(document.activeElement).toBe(button("Open it"));
  });
});
