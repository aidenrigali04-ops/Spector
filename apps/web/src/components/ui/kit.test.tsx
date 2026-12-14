// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { Button } from "./button";
import { Card, CardBody, CardDescription, CardFooter, CardHeader, CardTitle } from "./card";
import { Chip } from "./chip";
import { Menu, MenuContent, MenuItem, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "./menu";
import { STATUS_KINDS, STATUS_UI, StatusBadge } from "./status-badge";

/*
 * The chat screens' primitives, now part of the shell's kit (owner, 2026-12-07: one interface): the citation
 * status badge, the rich menu, the chip and the card. The shell's own button, fields, tabs, tips and dialogs have
 * their own pages on /internal/design.
 */

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  // jsdom has no layout; Radix's popper only needs these to exist.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
});

let root: Root | undefined;
let host: HTMLElement | undefined;

function render(ui: ReactNode) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(ui));
  return host;
}

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  document.body.innerHTML = "";
  root = undefined;
  host = undefined;
});

const byRole = (role: string, scope: ParentNode = document) => [
  ...scope.querySelectorAll<HTMLElement>(`[role="${role}"]`),
];
/** Radix moves focus on the next tick (roving focus, focus return), so let timers run too. */
const key = (el: Element, k: string) =>
  act(async () => {
    el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 0));
  });
const focus = (el: HTMLElement) => act(() => el.focus());

describe("Button", () => {
  it("keeps its name while it's loading: the label turns see-through, not hidden, so a screen reader still hears it", () => {
    const host = render(
      <Button loading onClick={() => undefined}>
        Review
      </Button>,
    );
    const button = host.querySelector("button")!;
    expect(button.getAttribute("aria-busy")).toBe("true");
    expect(button.textContent).toBe("Review");
    const label = [...button.querySelectorAll("span")].find((s) => s.textContent === "Review")!;
    // visibility: hidden (Tailwind's invisible) takes the text out of the accessibility tree; opacity doesn't.
    expect(label.className).not.toMatch(/\binvisible\b/);
    expect(label.className).toMatch(/\bopacity-0\b/);
  });
});

describe("StatusBadge", () => {
  it("uses the five agreed words", () => {
    expect(STATUS_KINDS.map((k) => STATUS_UI[k].label)).toEqual([
      "Verified",
      "Needs review",
      "Not found",
      "Mismatch",
      "Unchecked",
    ]);
  });

  it.each(STATUS_KINDS)(
    "%s shows its word and a hidden icon, so it never relies on colour",
    (kind) => {
      const span = render(<StatusBadge status={kind} />).firstElementChild!;
      expect(span.textContent).toContain(STATUS_UI[kind].label);
      const svg = span.querySelector("svg")!;
      expect(svg.getAttribute("aria-hidden")).toBe("true");
    },
  );

  it("gives each status its own icon, so the two red ones differ by shape too", () => {
    const icons = STATUS_KINDS.map((k) =>
      render(<StatusBadge status={k} />)
        .querySelector("svg")!
        .getAttribute("class"),
    );
    expect(new Set(icons).size).toBe(STATUS_KINDS.length);
  });

  it("reads its colours from the status tokens", () => {
    const span = render(<StatusBadge status="review" />).firstElementChild!;
    expect(span.className).toContain("bg-status-review-bg");
    expect(span.className).toContain("text-status-review-fg");
  });
});

describe("Menu", () => {
  it("opens from the keyboard into a menu of items, and Escape returns focus", async () => {
    render(
      <Menu>
        <MenuTrigger asChild>
          <Button variant="secondary">Mode</Button>
        </MenuTrigger>
        <MenuContent>
          <MenuRadioGroup value="quick">
            <MenuRadioItem value="quick">Quick</MenuRadioItem>
            <MenuRadioItem value="thorough">Thorough</MenuRadioItem>
          </MenuRadioGroup>
          <MenuItem>Settings</MenuItem>
          <MenuItem destructive>Delete run</MenuItem>
        </MenuContent>
      </Menu>,
    );
    const trigger = document.querySelector("button")!;
    expect(trigger.getAttribute("aria-haspopup")).toBe("menu");
    focus(trigger);
    await key(trigger, "Enter");

    const menu = byRole("menu")[0];
    expect(menu).toBeDefined();
    expect(byRole("menuitemradio", menu)).toHaveLength(2);
    expect(byRole("menuitem", menu)).toHaveLength(2);
    const del = byRole("menuitem", menu)[1];
    // Stays red when highlighted, on the red-tinted surface (pair checked in contrast.test.ts).
    expect(del.className).toContain("data-highlighted:bg-danger-soft");
    expect(del.className).toContain("data-highlighted:text-danger");
    expect(del.className).not.toContain("data-highlighted:text-ink");
    expect(byRole("menuitemradio", menu)[0].getAttribute("aria-checked")).toBe("true");
    for (const item of [...byRole("menuitemradio", menu), ...byRole("menuitem", menu)]) {
      expect(item.className).toMatch(/data-highlighted:bg-(surface|danger-soft)/);
      expect(item.className).toContain("forced-colors:data-highlighted:outline-[Highlight]");
    }

    await key(document.activeElement!, "Escape");
    expect(byRole("menu")).toHaveLength(0);
    expect(document.activeElement).toBe(trigger);
  });
});

describe("Chip", () => {
  it("has a remove button named after its label, reachable by Tab, with a 44px target", () => {
    let removed = 0;
    render(<Chip label="brief.pdf" onRemove={() => removed++} />);
    const button = document.querySelector("button")!;
    expect(button.type).toBe("button");
    expect(button.getAttribute("aria-label")).toBe("Remove brief.pdf");
    expect(button.tabIndex).toBe(0);
    expect(button.classList.contains("tap-target")).toBe(true);
    expect(button.className).toContain("focus-visible:outline-cta");
    act(() => button.click());
    expect(removed).toBe(1);
  });

  it("is removable from the keyboard with Delete or Backspace on the remove button", async () => {
    let removed = 0;
    render(<Chip label="brief.pdf" onRemove={() => removed++} />);
    const button = document.querySelector("button")!;
    focus(button);
    await key(button, "Delete");
    await key(button, "Backspace");
    expect(removed).toBe(2);
  });

  it("has no button when it can't be removed", () => {
    expect(render(<Chip label="Quick" />).querySelector("button")).toBeNull();
  });
});

describe("Card", () => {
  it("renders its slots with a heading", () => {
    render(
      <Card>
        <CardHeader>
          <CardTitle>Run summary</CardTitle>
          <CardDescription>7 citations</CardDescription>
        </CardHeader>
        <CardBody>Body</CardBody>
        <CardFooter>Footer</CardFooter>
      </Card>,
    );
    expect(document.querySelector("h3")!.textContent).toBe("Run summary");
    expect(document.body.textContent).toContain("Footer");
  });
});
