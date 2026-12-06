// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { Badge, STATUS_KINDS, STATUS_UI, StatusBadge } from "./badge";
import { Button } from "./button";
import { Card, CardBody, CardDescription, CardFooter, CardHeader, CardTitle } from "./card";
import { Chip } from "./chip";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle, DialogTrigger, SheetContent } from "./dialog";
import { Input } from "./input";
import { Menu, MenuContent, MenuItem, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "./menu";
import { ScrollArea } from "./scroll-area";
import { Separator } from "./separator";
import { Skeleton } from "./skeleton";
import { UI_SCOPE } from "./scope";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "./tabs";
import { Textarea } from "./textarea";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./tooltip";

/**
 * Every focusable base component shows a visible focus ring drawn from the --ring token. The style
 * must be set explicitly: `outline-none` zeroes Tailwind's outline-style variable, so a width alone draws nothing.
 */
const FOCUS = "focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-ring";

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

const byRole = (role: string, scope: ParentNode = document) => [...scope.querySelectorAll<HTMLElement>(`[role="${role}"]`)];
/**
 * Reads the tap-target rule from globals.css and returns the smallest width and height its ::after
 * guarantees. Fails the test if the rule loses either axis or stops being centred.
 */
function tapTargetMinimum() {
  const css = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../../app/globals.css"), "utf8");
  const rule = /@utility tap-target\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? "";
  const px = (prop: string) => Number(new RegExp(`\\b${prop}:\\s*max\\(100%,\\s*(\\d+)px\\)`).exec(rule)?.[1] ?? 0);
  const centred =
    /top:\s*50%/.test(rule) && /left:\s*50%/.test(rule) && /transform:\s*translate\(-50%,\s*-50%\)/.test(rule);
  return { width: px("width"), height: px("height"), centred };
}

/** Radix moves focus on the next tick (roving focus, focus return), so let timers run too. */
const key = (el: Element, k: string) =>
  act(async () => {
    el.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, 0));
  });
const focus = (el: HTMLElement) => act(() => el.focus());

describe("Button", () => {
  it("is a native button of type button, with a visible focus ring", () => {
    const el = render(<Button>Check citations</Button>).querySelector("button")!;
    expect(el.type).toBe("button");
    expect(el.textContent).toBe("Check citations");
    expect(el.className).toContain(FOCUS);
  });

  it("has a touch target of at least 44 × 44px at every size, icon included", () => {
    expect(tapTargetMinimum()).toEqual({ width: 44, height: 44, centred: true });
    const html = render(
      <>
        <Button size="sm">a</Button>
        <Button size="md">b</Button>
        <Button size="lg">c</Button>
        <Button size="icon" aria-label="Attach">d</Button>
      </>,
    );
    for (const b of html.querySelectorAll("button")) expect(b.classList.contains("tap-target")).toBe(true);
  });

  it("lets the caller's className win over the defaults", () => {
    const b = render(
      <Button size="md" className="h-14 rounded-full">
        Send
      </Button>,
    ).querySelector("button")!;
    const classes = b.className.split(" ");
    expect(classes).toContain("rounded-full");
    expect(classes).not.toContain("rounded-control");
    expect(classes).toContain("h-14");
    expect(classes).not.toContain("h-10");
  });

  it("can be disabled, and then cannot take focus", () => {
    const el = render(<Button disabled>Send</Button>).querySelector("button")!;
    expect(el.disabled).toBe(true);
    focus(el);
    expect(document.activeElement).not.toBe(el);
  });

  it("renders its child instead with asChild, keeping the styles", () => {
    const a = render(
      <Button asChild variant="outline">
        <a href="/docs">Docs</a>
      </Button>,
    ).querySelector("a")!;
    expect(a.getAttribute("href")).toBe("/docs");
    expect(a.className).toContain(FOCUS);
  });
});

describe("Input and Textarea", () => {
  it("are text boxes that take focus and show a focus ring", () => {
    const html = render(
      <>
        <Input aria-label="Name" />
        <Textarea aria-label="Brief" />
      </>,
    );
    const [input, textarea] = [html.querySelector("input")!, html.querySelector("textarea")!];
    for (const el of [input, textarea]) {
      expect(el.className).toContain(FOCUS);
      focus(el);
      expect(document.activeElement).toBe(el);
    }
  });

  it("mark an error with aria-invalid, not colour alone", () => {
    const html = render(
      <>
        <Input aria-label="Name" invalid />
        <Textarea aria-label="Brief" invalid />
      </>,
    );
    expect(html.querySelector("input")!.getAttribute("aria-invalid")).toBe("true");
    expect(html.querySelector("textarea")!.getAttribute("aria-invalid")).toBe("true");
  });

  it("let the caller's height and radius win", () => {
    const input = render(<Input aria-label="Name" className="h-9 rounded-full" />).querySelector("input")!;
    const classes = input.className.split(" ");
    expect(classes).toEqual(expect.arrayContaining(["h-9", "rounded-full"]));
    expect(classes).not.toContain("h-11");
    expect(classes).not.toContain("rounded-control");
  });

  it("leave aria-invalid off when there is no error", () => {
    expect(render(<Input aria-label="Name" />).querySelector("input")!.hasAttribute("aria-invalid")).toBe(false);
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

  it.each(STATUS_KINDS)("%s shows its word and a hidden icon, so it never relies on colour", (kind) => {
    const span = render(<StatusBadge status={kind} />).firstElementChild!;
    expect(span.textContent).toContain(STATUS_UI[kind].label);
    const svg = span.querySelector("svg")!;
    expect(svg.getAttribute("aria-hidden")).toBe("true");
  });

  it("gives each status its own icon, so the two red ones differ by shape too", () => {
    const icons = STATUS_KINDS.map((k) => render(<StatusBadge status={k} />).querySelector("svg")!.getAttribute("class"));
    expect(new Set(icons).size).toBe(STATUS_KINDS.length);
  });

  it("reads its colours from the status tokens", () => {
    const span = render(<StatusBadge status="review" />).firstElementChild!;
    expect(span.className).toContain("bg-status-review-bg");
    expect(span.className).toContain("text-status-review-fg");
  });

  it("plain Badge renders its text and is not focusable", () => {
    const span = render(<Badge>Quick</Badge>).firstElementChild!;
    expect(span.textContent).toBe("Quick");
    expect(span.hasAttribute("tabindex")).toBe(false);
  });
});

describe("Tabs", () => {
  it("has a tablist of tabs controlling tab panels, moved through with the arrow keys", async () => {
    render(
      <Tabs defaultValue="a">
        <TabsList aria-label="Views">
          <TabsTrigger value="a">Results</TabsTrigger>
          <TabsTrigger value="b">Source</TabsTrigger>
        </TabsList>
        <TabsContent value="a">One</TabsContent>
        <TabsContent value="b">Two</TabsContent>
      </Tabs>,
    );
    expect(byRole("tablist")).toHaveLength(1);
    const tabs = byRole("tab");
    expect(tabs).toHaveLength(2);
    for (const t of tabs) {
      expect(t.className).toContain(FOCUS);
      expect(t.classList.contains("tap-target")).toBe(true);
      // Forced-colours mode drops the selected tab's fill and shadow; the outline keeps it visible.
      expect(t.className).toContain("forced-colors:data-[state=active]:outline-solid");
    }
    expect(byRole("tabpanel")[0].className).toContain(FOCUS);

    focus(tabs[0]);
    await key(tabs[0], "ArrowRight");
    expect(document.activeElement).toBe(tabs[1]);
    expect(tabs[1].getAttribute("aria-selected")).toBe("true");
  });
});

describe("Tooltip", () => {
  it("opens on keyboard focus with role tooltip, inside the design scope", () => {
    render(
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button size="icon" aria-label="Attach a file">
              +
            </Button>
          </TooltipTrigger>
          <TooltipContent>Attach a file</TooltipContent>
        </Tooltip>
      </TooltipProvider>,
    );
    const trigger = document.querySelector("button")!;
    focus(trigger);
    const tip = byRole("tooltip")[0];
    expect(tip.textContent).toBe("Attach a file");
    expect(tip.closest(`.${UI_SCOPE}`)).not.toBeNull();
  });
});

function DialogFixture({ sheet = false }: { sheet?: boolean }) {
  const Content = sheet ? SheetContent : DialogContent;
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button>Open preview</Button>
      </DialogTrigger>
      <Content>
        <DialogTitle>Brown v. Board of Education</DialogTitle>
        <DialogDescription>347 U.S. 483 (1954)</DialogDescription>
        <Input aria-label="Note" />
        <DialogFooter>
          <Button variant="outline">Keep it</Button>
          <Button>Save</Button>
        </DialogFooter>
      </Content>
    </Dialog>
  );
}

describe.each([
  ["Dialog", false],
  ["Sheet", true],
])("%s", (_name, sheet) => {
  it("is a labelled modal dialog that takes focus and gives it back on Escape", async () => {
    render(<DialogFixture sheet={sheet} />);
    const trigger = document.querySelector("button")!;
    focus(trigger);
    act(() => trigger.click());

    const dialog = byRole("dialog")[0];
    expect(dialog).toBeDefined();
    expect(dialog.closest(`.${UI_SCOPE}`)).not.toBeNull();
    const title = document.getElementById(dialog.getAttribute("aria-labelledby")!)!;
    expect(title.textContent).toBe("Brown v. Board of Education");
    expect(dialog.contains(document.activeElement)).toBe(true);

    const close = [...dialog.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === "Close")!;
    expect(close.className).toContain(FOCUS);
    expect(close.classList.contains("tap-target")).toBe(true);

    // Footer: DOM order is visual order at every width (no reversed stacking on phones).
    const footer = [...dialog.querySelectorAll("button")].find((b) => b.textContent === "Keep it")!.parentElement!;
    expect(footer.className).not.toMatch(/reverse/);
    if (sheet) expect(dialog.className).toContain("animate-[sheet-in-right");

    await key(document.activeElement!, "Escape");
    expect(byRole("dialog")).toHaveLength(0);
    expect(document.activeElement).toBe(trigger);
  });
});

describe("Menu", () => {
  it("opens from the keyboard into a menu of items, and Escape returns focus", async () => {
    render(
      <Menu>
        <MenuTrigger asChild>
          <Button variant="outline">Mode</Button>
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
    expect(menu.closest(`.${UI_SCOPE}`)).not.toBeNull();
    expect(byRole("menuitemradio", menu)).toHaveLength(2);
    expect(byRole("menuitem", menu)).toHaveLength(2);
    const del = byRole("menuitem", menu)[1];
    // Stays red when highlighted, on the red-tinted surface (pair checked in contrast.test.ts).
    expect(del.className).toContain("data-highlighted:bg-destructive-subtle");
    expect(del.className).toContain("data-highlighted:text-destructive-subtle-foreground");
    expect(del.className).not.toContain("data-highlighted:text-accent-foreground");
    expect(byRole("menuitemradio", menu)[0].getAttribute("aria-checked")).toBe("true");
    for (const item of [...byRole("menuitemradio", menu), ...byRole("menuitem", menu)]) {
      expect(item.className).toMatch(/data-highlighted:bg-(accent|destructive-subtle)/);
      expect(item.className).toContain("forced-colors:data-highlighted:outline-[Highlight]");
    }

    await key(document.activeElement!, "Escape");
    expect(byRole("menu")).toHaveLength(0);
    expect(document.activeElement).toBe(trigger);
  });
});

describe("ScrollArea", () => {
  it("is a labelled region that can take focus, so keyboard users can scroll it", () => {
    render(
      <ScrollArea label="Citations" className="h-40">
        <p>Long list</p>
      </ScrollArea>,
    );
    const region = byRole("region")[0];
    expect(region.getAttribute("aria-label")).toBe("Citations");
    expect(region.tabIndex).toBe(0);
    expect(region.className).toContain("focus-visible:outline-solid");
    expect(region.className).toContain("focus-visible:outline-ring");
    focus(region);
    expect(document.activeElement).toBe(region);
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
    expect(button.className).toContain("focus-visible:outline-ring");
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

describe("Separator", () => {
  it("is a separator, with aria-orientation when vertical", () => {
    render(
      <>
        <Separator />
        <Separator orientation="vertical" />
        <Separator decorative />
      </>,
    );
    const seps = byRole("separator");
    expect(seps).toHaveLength(2);
    expect(seps[1].getAttribute("aria-orientation")).toBe("vertical");
    expect(byRole("none")).toHaveLength(1);
  });
});

describe("Skeleton", () => {
  it("is hidden from screen readers and stops pulsing under reduced motion", () => {
    const el = render(<Skeleton className="h-4 w-32" />).firstElementChild!;
    expect(el.getAttribute("aria-hidden")).toBe("true");
    expect(el.className).toContain("motion-reduce:animate-none");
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
