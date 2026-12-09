// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { SETTINGS_HOME } from "@/components/shell/nav";

/*
 * Regression (2026-12-08, "Settings and Firm settings navigation is bugging out"): the account menu linked to
 * /settings, which is only a redirect in the config, so every visit took a second round trip; and the settings
 * layout's scroller stays mounted from section to section, so a section opened at the last one's scroll offset.
 */

let pathname = "/settings/firm";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const { SECTIONS, SettingsNavList, SettingsScrollReset, sectionAt, SETTINGS_SCROLLER } = await import("./settings-nav");

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
});

function render(node: React.ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(node));
  return host;
}

describe("Settings navigation", () => {
  it("links Settings and Firm settings straight to a page, never through the /settings redirect", () => {
    expect(SETTINGS_HOME).toBe(SECTIONS[0].href);
    const rail = readFileSync(join(process.cwd(), "src/components/shell/rail.tsx"), "utf8");
    expect(rail).not.toMatch(/href="\/settings"/);
    for (const s of SECTIONS) {
      const page = join(process.cwd(), "src/app/(paper)/(app)", s.href, "page.tsx");
      expect(() => readFileSync(page)).not.toThrow();
    }
  });

  it("marks exactly one section, on its page and under it", () => {
    expect(sectionAt("/settings/members")).toBe("/settings/members");
    expect(sectionAt("/settings/properties/new")).toBe("/settings/properties");
    expect(sectionAt("/settingsx")).toBeNull();
    const host = render(<SettingsNavList pathname="/settings/audit" />);
    const marked = [...host.querySelectorAll("[aria-current=page]")].map((a) => a.textContent);
    expect(marked).toEqual(["Audit log"]);
  });

  it("opens each section at its top: the shared scroller is reset when the address changes", () => {
    const scroller = document.createElement("div");
    scroller.id = SETTINGS_SCROLLER;
    document.body.append(scroller);
    pathname = "/settings/audit";
    render(<SettingsScrollReset />);
    scroller.scrollTop = 900;
    pathname = "/settings/firm";
    act(() => root!.render(<SettingsScrollReset key="next" />));
    expect(scroller.scrollTop).toBe(0);
  });
});
