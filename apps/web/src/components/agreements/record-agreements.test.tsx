// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { RecordAgreements as Loaded } from "@/server/agreements/record";

/*
 * A record's Agreements section (Agreements, slice 7): the signed agreements with who signed, the value and the
 * signed copy, what's still out or in draft, See all, and New agreement, which reads the templates only when it's
 * asked for and files the new one under the record. The route and the action are stood in for;
 * server/agreements/record.test.ts runs the real read against the database.
 */

const templates = vi.hoisted(() => vi.fn());
const notify = vi.hoisted(() => vi.fn());
const dialog = vi.hoisted(() => vi.fn());
vi.mock("@/app/(paper)/(app)/agreements/actions", () => ({ templatesForNewAgreement: templates }));
vi.mock("@/components/shell/shell-context", () => ({ useShell: () => ({ notify }) }));
vi.mock("./new-agreement-dialog", () => ({
  NewAgreementDialog: (props: { open: boolean; initialClient: unknown; initialMatter: unknown }) => {
    dialog(props);
    return props.open ? <div role="dialog">New agreement</div> : null;
  },
}));
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode } & React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const { RecordAgreements, pendingText } = await import("./record-agreements");

const CLIENT = "5eed0000-0000-4000-8000-0000000c11e1";
const MATTER = "5eed0000-0000-4000-8000-00000000a771";
const LOADED: Loaded = {
  client: { id: CLIENT, name: "Bellhaven Marine Supply Inc." },
  signed: [
    { id: "a1", title: "Engagement letter", signers: "Marcus Hale and Dana Okafor", value: "$5,000", when: "Dec 4", exact: "Dec 4, 2026, 10:42 AM" },
  ],
  signedCount: 1,
  out: 2,
  drafts: 1,
};

let host: HTMLDivElement;
let root: Root | null = null;
let answer: Loaded = LOADED;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

beforeEach(() => {
  answer = LOADED;
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(answer), { status: 200 })),
  );
  templates.mockReset();
  dialog.mockReset();
  notify.mockReset();
});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
  vi.unstubAllGlobals();
});

const settle = () => act(async () => new Promise((r) => setTimeout(r, 0)));
async function render(kind: "client" | "matter", id: string) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <TooltipProvider>
        <RecordAgreements kind={kind} id={id} />
      </TooltipProvider>,
    ),
  );
  await settle();
}
const button = (name: string) => [...host.querySelectorAll("button")].find((b) => b.textContent?.includes(name))!;

describe("a record's Agreements", () => {
  it("lists what's signed, with the signed copy, and says what's still out", async () => {
    await render("client", CLIENT);
    expect(fetch).toHaveBeenCalledWith(`/api/agreements/records/client/${CLIENT}`);
    const text = host.textContent ?? "";
    expect(text).toContain("Engagement letter");
    expect(text).toContain("Signed by Marcus Hale and Dana Okafor");
    expect(text).toContain("$5,000");
    expect(text).toContain("2 out for signature · 1 draft");
    expect(host.querySelector('a[href="/agreements/a1"]')).not.toBeNull();
    expect(host.querySelector('a[href="/agreements/a1/certificate"]')?.getAttribute("target")).toBe("_blank");
    expect([...host.querySelectorAll("a")].find((a) => a.textContent === "See all")?.getAttribute("href")).toBe(`/agreements?client=${CLIENT}`);
  });

  it("says when nothing is signed yet", async () => {
    answer = { ...LOADED, signed: [], signedCount: 0, out: 0, drafts: 0 };
    await render("client", CLIENT);
    expect(host.textContent).toContain("No signed agreements yet.");
    expect([...host.querySelectorAll("a")].some((a) => a.textContent === "See all")).toBe(false);
  });

  it("reads the templates only when New agreement is asked for, and files it on the matter", async () => {
    templates.mockResolvedValue([]);
    await render("matter", MATTER);
    expect(templates).not.toHaveBeenCalled();
    // See all opens the matter's own agreements, the ones counted here, not the whole client's.
    expect([...host.querySelectorAll("a")].find((a) => a.textContent === "See all")?.getAttribute("href")).toBe(`/agreements?matter=${MATTER}`);
    await act(async () => button("New agreement").click());
    await settle();
    expect(templates).toHaveBeenCalledTimes(1);
    expect(host.querySelector('[role="dialog"]')).not.toBeNull();
    expect(dialog).toHaveBeenLastCalledWith(
      expect.objectContaining({ open: true, initialClient: LOADED.client, initialMatter: MATTER }),
    );
  });

  it("says so when the templates can't be read", async () => {
    templates.mockResolvedValue(null);
    await render("client", CLIENT);
    await act(async () => button("New agreement").click());
    await settle();
    expect(notify).toHaveBeenCalledWith("Couldn't load the templates. Try again.", { tone: "danger" });
    expect(host.querySelector('[role="dialog"]')).toBeNull();
  });

  it("words what's pending", () => {
    expect(pendingText(0, 0)).toBeNull();
    expect(pendingText(1, 0)).toBe("1 out for signature");
    expect(pendingText(0, 2)).toBe("2 drafts");
  });
});
