// @vitest-environment jsdom
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MODULE_SCREENS } from "./index";
import { CONSENT_LINE } from "./meetings-screen";
import { NOT_BUILT, PREVIEW_NOTE_ID, PREVIEW_TEXT } from "./shared";

const SLUGS = [
  "documents",
  "templates",
  "agents",
  "review-tables",
  "agreements",
  "invoicing",
  "calendar",
  "email",
  "messages",
  "meetings",
];

const PROVIDER_NAMES = /claude|anthropic|gemini|openai|gpt|lyxe|fyse|sylis|anton/i;

function render(slug: string): HTMLElement {
  const Screen = MODULE_SCREENS[slug];
  if (!Screen) throw new Error(`no screen for ${slug}`);
  const root = document.createElement("div");
  root.innerHTML = renderToString(createElement(Screen));
  return root;
}

describe("shown module screens", () => {
  it("has a screen for every planned slug and nothing else", () => {
    expect(Object.keys(MODULE_SCREENS).sort()).toEqual([...SLUGS].sort());
  });

  describe.each(SLUGS)("%s", (slug) => {
    it("renders under the Preview banner, leaving the page's one h1 to the frame", () => {
      const root = render(slug);
      const note = root.querySelector('[role="note"]');
      expect(note?.textContent).toBe(PREVIEW_TEXT);
      // One quiet line: an icon and caption text, no box.
      expect(note!.className).toContain("text-xs");
      expect(note!.className).not.toMatch(/\bborder\b|bg-surface|rounded/);
      expect(note!.querySelectorAll("svg")).toHaveLength(1);
      // The frame's header carries the title; the screen never repeats it.
      expect(root.querySelectorAll("h1")).toHaveLength(0);
      expect(root.querySelector("[data-page-intro] p")?.textContent?.trim()).not.toBe("");
    });

    it("lets every inert control announce the preview", () => {
      const root = render(slug);
      for (const el of root.querySelectorAll("button, input")) {
        expect(el.getAttribute("aria-describedby"), el.outerHTML).toBe(PREVIEW_NOTE_ID);
      }
      expect(root.querySelector(`#${PREVIEW_NOTE_ID}`)?.getAttribute("role")).toBe("note");
    });

    it("builds every pill from the shared pill and badge", () => {
      const root = render(slug);
      // A toggle or filter pill: the shared pill shape, and the selected one carries a check, not colour alone.
      for (const b of root.querySelectorAll("button[aria-pressed]")) {
        expect(b.className, b.outerHTML).toContain("h-7");
        expect(b.className, b.outerHTML).toContain("rounded-full");
        expect(b.querySelector("svg") !== null, b.outerHTML).toBe(
          b.getAttribute("aria-pressed") === "true",
        );
      }
      // No hand-rolled pill: anything rounded-full and 28px high comes from ui/chip.
      for (const el of root.querySelectorAll("li.rounded-full, li.h-7"))
        throw new Error(`hand-rolled pill: ${el.outerHTML}`);
    });

    it("names no model or provider", () => {
      const root = render(slug);
      expect(root.textContent ?? "").not.toMatch(PROVIDER_NAMES);
      const attrs = [...root.querySelectorAll("[title], [aria-label], [placeholder]")].flatMap(
        (el) => ["title", "aria-label", "placeholder"].map((a) => el.getAttribute(a) ?? ""),
      );
      expect(attrs.join(" ")).not.toMatch(PROVIDER_NAMES);
    });

    it("has one primary action and only inert controls", () => {
      const root = render(slug);
      const buttons = [...root.querySelectorAll("button")];
      expect(buttons.length).toBeGreaterThan(0);
      for (const b of buttons) {
        expect(b.getAttribute("type"), b.outerHTML).toBe("button");
        expect(b.getAttribute("aria-disabled"), b.outerHTML).toBe("true");
        expect(b.getAttribute("title"), b.outerHTML).toBe(NOT_BUILT);
      }
      for (const input of root.querySelectorAll("input, textarea")) {
        expect(input.hasAttribute("readonly"), input.outerHTML).toBe(true);
      }
      // Nothing that submits or navigates.
      expect(root.querySelectorAll("form, a[href], select")).toHaveLength(0);
      // The header's action is the screen's only primary button.
      const primary = buttons.filter((b) => b.className.split(/\s+/).includes("bg-cta"));
      expect(primary).toHaveLength(1);
      expect(root.querySelector("header")?.contains(primary[0]!)).toBe(true);
    });

    it("uses only the type tokens, never the display size", () => {
      const html = render(slug).innerHTML;
      expect(html).not.toMatch(/\btext-(?:3xl|4xl)\b|\btext-\[\d/);
    });
  });

  it("invoicing gives the row's action its own right-aligned column", () => {
    const root = render("invoicing");
    const table = root.querySelector("table")!;
    const headers = [...table.querySelectorAll("th")].map((th) => th.textContent);
    expect(headers.at(-2)).toBe("Status");
    expect(headers.at(-1)).toBe("Action");
    for (const row of table.querySelectorAll("tbody tr")) {
      const [status, action] = [...row.querySelectorAll("td")].slice(-2);
      expect(status!.querySelector("button")).toBeNull();
      expect(action!.className).toContain("text-right");
    }
  });

  it("calendar shows each event's time on one line and its title on up to three", () => {
    const cell = [...render("calendar").querySelectorAll('[role="cell"]')].find((c) =>
      c.textContent?.includes("Hearing"),
    )!;
    expect(cell.querySelector(".line-clamp-3")?.textContent).toBe("Hearing on motion to dismiss");
    expect(cell.querySelector(".whitespace-nowrap")?.textContent).toBe("9:30 AM");
  });

  it("messages shows sample citations with the real result badge", () => {
    const badges = render("messages").querySelectorAll('[data-status="verified"]');
    expect(badges.length).toBeGreaterThan(0);
    for (const b of badges) expect(b.textContent).toBe("Verified");
  });

  it("calendar tints each event by its type, as the legend colours it", () => {
    const blocks = render("calendar").querySelectorAll("[data-kind]");
    expect(blocks.length).toBeGreaterThan(0);
    for (const b of blocks) {
      const kind = b.getAttribute("data-kind");
      expect(b.className).toContain("border-l-2");
      expect(b.className).toContain(`border-event-${kind}`);
      expect(b.className).toContain(`bg-event-${kind}/10`);
      // Never a status hue: those mean verification results.
      expect(b.className).not.toMatch(/status-/);
    }
  });

  it("messages marks each unread count with a filled badge and a medium-weight channel name", () => {
    const badges = render("messages").querySelectorAll("[data-unread]");
    expect([...badges].map((b) => b.textContent)).toEqual(["2 unread", "3 unread", "1 unread"]);
    for (const b of badges) {
      expect(b.className).toContain("bg-cta");
      expect(b.className).toContain("tabular-nums");
      expect(b.closest("li")!.className).toContain("font-medium");
    }
  });

  it("email marks unread mail with a dot and a semibold sender, and leaves read mail regular", () => {
    const rows = [...render("email").querySelectorAll("section li")];
    const unread = rows.filter((r) => r.querySelector("[data-unread]"));
    expect(unread).toHaveLength(1);
    expect(unread[0]!.textContent).toContain("Unread: Jordan Park");
    expect(unread[0]!.querySelector(".font-semibold")).not.toBeNull();
    for (const r of rows.filter((x) => !unread.includes(x)))
      expect(r.querySelector(".font-semibold, .font-medium")).toBeNull();
  });

  it("agreements cards don't repeat their column's status", () => {
    const root = render("agreements");
    for (const col of root.querySelectorAll("section[aria-label]")) {
      expect(col.querySelectorAll("li [data-tone]"), col.getAttribute("aria-label")!).toHaveLength(
        0,
      );
    }
  });

  it("templates mark no card as selected", () => {
    const gallery = render("templates").querySelector('section[aria-label="Template gallery"]')!;
    expect(gallery.querySelectorAll("[aria-current]")).toHaveLength(0);
    expect(gallery.querySelector("li.border-cta")).toBeNull();
  });

  it("review tables keep the document column in view and say the table scrolls", () => {
    const root = render("review-tables");
    expect(root.querySelector("[data-scroll-hint]")?.textContent).toBe(
      "Scroll sideways to see every column.",
    );
    for (const row of root.querySelectorAll("tr"))
      expect(row.firstElementChild!.className).toContain("first:sticky");
  });

  it("meetings carries the consent line", () => {
    expect(render("meetings").textContent).toContain(CONSENT_LINE);
    expect(CONSENT_LINE).toBe("Recording starts only after everyone agrees.");
  });
});
