// @vitest-environment jsdom
import { createElement, type ReactElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ClientList, ClientView } from "@/components/firm/client-list";
import { FirmLoadError } from "@/components/firm/firm-body";
import { MatterList } from "@/components/firm/matter-list";
import { HistoryList } from "@/components/history/history-list";
import { CoverageBody } from "@/components/coverage/coverage-body";
import { MODULE_SCREENS } from "@/components/modules";
import { SettingsForm } from "@/components/settings/settings-form";
import type { CheckRecord } from "@/lib/check-record";
import { MODULE_LINES, ModulePlaceholder } from "./module-placeholder";

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ push: () => {} }),
}));

const check: CheckRecord = {
  id: "a",
  documentName: "a.pdf",
  pasted: false,
  mode: "quick",
  state: "finished",
  startedAt: "2026-12-06T14:14:00.000Z",
  finishedAt: "2026-12-06T14:15:00.000Z",
  counts: {
    Verified: 1,
    "Needs review": 0,
    "Not found": 0,
    Mismatch: 0,
    Unchecked: 0,
    "Not finished": 0,
  },
  summary: "1 citation: 1 verified",
} as CheckRecord;

const client = {
  id: "c1",
  name: "Bellhaven Marine Supply Inc.",
  kind: "organization" as const,
  matterCount: 1,
};
const matter = {
  id: "m1",
  name: "Bellhaven contract dispute",
  clientId: "c1",
  clientName: client.name,
  access: "open" as const,
  teamSize: 2,
};

/** Every inner page's body, as the frame shows it under its header. */
const PAGES: [string, ReactElement][] = [
  ...Object.entries(MODULE_SCREENS).map(
    ([slug, Screen]) => [slug, createElement(Screen)] as [string, ReactElement],
  ),
  ["history", <HistoryList key="h" checks={[check]} checksOn />],
  ["history, empty", <HistoryList key="e" checks={[]} checksOn />],
  ["clients", <ClientList key="cl" clients={[client]} canCreate />],
  ["clients, empty", <ClientList key="ce" clients={[]} canCreate={false} />],
  ["a client", <ClientView key="cv" client={client} matters={[matter]} canCreate />],
  ["matters", <MatterList key="ml" matters={[matter]} canCreate />],
  ["matters, empty", <MatterList key="me" matters={[]} canCreate={false} />],
  ["a firm page that couldn't load", <FirmLoadError key="fe" line="Couldn't load matters." />],
  ["settings", <SettingsForm key="s" />],
  [
    "coverage",
    <CoverageBody
      key="c"
      max={150}
      cap={50}
      days={30}
      fixture={false}
      history
      membersKept={false}
    />,
  ],
  [
    "coverage, fixture mode",
    <CoverageBody key="cf" max={150} cap={50} days={30} fixture history membersKept={false} />,
  ],
];

function render(ui: ReactElement): HTMLElement {
  const root = document.createElement("div");
  root.innerHTML = renderToString(ui);
  return root;
}

describe("inner pages share one container and one header pattern", () => {
  const inner = (root: HTMLElement) => root.querySelector("[data-page-body] > div")!.className;
  const reference = inner(render(PAGES[0]![1]));

  it.each(PAGES)("%s sits in the shared container", (_name, ui) => {
    const root = render(ui);
    expect(root.querySelectorAll("[data-page-body]")).toHaveLength(1);
    // Same max width, side padding and top padding as every other inner page.
    expect(inner(root)).toBe(reference);
    expect(reference).toMatch(/max-w-\[1100px\]/);
    expect(reference).toMatch(/\bpx-4\b.*\bsm:px-6\b|\bsm:px-6\b.*\bpx-4\b/);
    // The frame's header carries the only h1.
    expect(root.querySelectorAll("h1")).toHaveLength(0);
    // At most one intro row, and it never repeats a heading.
    const intros = root.querySelectorAll("[data-page-intro]");
    expect(intros.length).toBeLessThanOrEqual(1);
    expect(intros[0]?.querySelector("h1, h2, h3") ?? null).toBeNull();
  });

  it("gives placeholders an empty state with no button", () => {
    const root = render(<ModulePlaceholder line={MODULE_LINES["/documents"]!} />);
    expect(root.querySelector("[data-module-placeholder]")?.textContent).toContain(
      "Not built yet.",
    );
    expect(root.querySelectorAll("a, button")).toHaveLength(0);
  });
});
