// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { TimelineItem } from "@/server/crm/timeline";
import { TimelineCard, TimelineSubject } from "./timeline";

/*
 * A signed agreement's card on a client's timeline (Agreements, slice 7): who signed it, its value and who sent
 * it, with the agreement and its signed copy a click away. The card's menu is stood in for; it has its own tests.
 */

vi.mock("./log-sheets", () => ({ ActivityMenu: () => null, itemKey: (i: { key: string }) => i.key, useActivityActions: () => null }));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode } & React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const SIGNED: TimelineItem = {
  kind: "agreement",
  key: "agreement:a1",
  id: "a1",
  at: "2026-12-04T18:42:00Z",
  matterId: null,
  matterNumber: null,
  personId: null,
  personName: null,
  byId: "u1",
  by: "Rachel Lee",
  title: "Engagement letter",
  signers: ["Marcus Hale", "Dana Okafor"],
  valueCents: 500000,
  currency: "USD",
  hash: "abc",
} as TimelineItem;

let host: HTMLDivElement;
let root: Root | null = null;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
});

function render(item: TimelineItem) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <TimelineSubject.Provider value={{ object: "client", id: "c1" }}>
        <TimelineCard item={item} timeZone="America/Los_Angeles" />
      </TimelineSubject.Provider>,
    ),
  );
}

describe("a signed agreement on the timeline", () => {
  it("says who signed it, then its value and who sent it", () => {
    render(SIGNED);
    const lines = [...host.querySelectorAll("p")].map((p) => p.textContent);
    expect(lines).toContain("Agreement signed by Marcus Hale and Dana Okafor");
    expect(lines).toContain("Engagement letter");
    expect(lines).toContain("$5,000 · Sent by Rachel Lee");
    expect(host.querySelector('a[href="/agreements/a1"]')?.textContent).toBe("Open agreement");
    expect(host.querySelector('a[href="/agreements/a1/certificate"]')?.getAttribute("target")).toBe("_blank");
  });

  it("leaves out what it doesn't know", () => {
    render({ ...SIGNED, signers: [], valueCents: null, by: null } as TimelineItem);
    const lines = [...host.querySelectorAll("p")].map((p) => p.textContent);
    expect(lines).toContain("Agreement signed");
    expect(lines.some((l) => l?.includes("Sent by"))).toBe(false);
  });
});

describe("a meeting from Meetings on the timeline (M7, slice 3)", () => {
  const HELD = {
    kind: "session",
    key: "session:s1",
    id: "s1",
    at: "2026-12-04T18:00:00Z",
    matterId: "m1",
    matterNumber: "2026-0001",
    personId: null,
    personName: null,
    byId: "u1",
    by: "Rachel Lee",
    title: "Acme debrief",
    endsAt: "2026-12-04T19:00:00Z",
    completed: true,
  } as TimelineItem;

  it("says who ran it and opens its notes", () => {
    render(HELD);
    const lines = [...host.querySelectorAll("p")].map((p) => p.textContent);
    expect(lines).toContain("Acme debrief");
    expect(host.textContent).toContain("run by Rachel Lee");
    expect(host.textContent).not.toContain("Not marked as held");
    expect(host.querySelector('a[href="/meetings/s1"]')?.textContent).toBe("Open meeting notes");
  });

  it("says so when it hasn't been marked as held", () => {
    render({ ...HELD, completed: false } as TimelineItem);
    expect(host.textContent).toContain("Not marked as held");
  });
});
