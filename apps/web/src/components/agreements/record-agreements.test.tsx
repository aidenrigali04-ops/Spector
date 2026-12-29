// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { MatterOnboarding, OnboardingStep } from "@/server/agreements/onboarding";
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

const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
const confirmStaff = vi.hoisted(() => vi.fn());
const openMatter = vi.hoisted(() => vi.fn());
vi.mock("@/app/(paper)/(app)/agreements/onboarding-actions", () => ({ confirmOnboardingStaff: confirmStaff, openOnboardedMatter: openMatter }));
// M1's own, tested in components/crm: here, what it's asked for and what each ending does.
const required = vi.hoisted(() => vi.fn());
vi.mock("../crm/required-dialog", () => ({
  RequiredDialog: (props: { ask: { stage: { name: string } } | null }) => {
    required(props);
    return props.ask ? <div role="dialog">Move to {props.ask.stage.name}</div> : null;
  },
}));

const { RecordAgreements, pendingText } = await import("./record-agreements");

const CLIENT = "5eed0000-0000-4000-8000-0000000c11e1";
const MATTER = "5eed0000-0000-4000-8000-00000000a771";
const CHOICES = { attorneys: [{ value: "dana", label: "Dana Okafor" }], practices: ["Commercial"] };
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
        <RecordAgreements kind={kind} id={id} choices={kind === "matter" ? CHOICES : undefined} />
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
    templates.mockResolvedValue({ templates: [], describes: false });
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

describe("after a matter's engagement is signed", () => {
  const step = (over: Partial<OnboardingStep>): OnboardingStep => ({ id: "s", key: "k", kind: "task", title: "Step", person: null, due: null, done: false, linked: false, ...over });
  const signed = (over: Partial<MatterOnboarding> = {}): Loaded => ({
    ...LOADED,
    onboarding: {
      followUps: [],
      onboardings: [
        {
          id: "o1",
          status: "open",
          opens: true,
          agreement: { id: "a1", title: "Engagement letter" },
          matter: { id: MATTER, name: "Lease renewal" },
          intakeOwner: "Omar Diaz",
          checklistVersion: 1,
          conflictsCleared: false,
          conflictsOnHold: false,
          canConfirm: true,
          steps: [
            step({ id: "s1", kind: "conflicts", title: "Conflicts cleared" }),
            step({ id: "dana", kind: "staff", title: "Lead on the matter", person: "Dana Okafor" }),
            step({ id: "s3", title: "Kickoff call", person: "Dana Okafor", due: "Dec 27", linked: true }),
            step({ id: "s4", kind: "stage", title: "Open the matter" }),
          ],
          ...over,
        },
      ],
    },
  });
  beforeEach(() => {
    for (const f of [confirmStaff, openMatter, refresh, required]) f.mockReset();
  });

  it("lists what's left and what opening waits for, and confirms a person", async () => {
    answer = signed();
    confirmStaff.mockResolvedValue({ ok: true });
    await render("matter", MATTER);
    const items = [...host.querySelectorAll('[aria-label="Steps after Engagement letter"] > li')].map((li) => li.textContent);
    expect(items).toEqual([
      "Conflicts cleared, to doClear them under Conflicts",
      "Dana Okafor, to doLead on the matterConfirm",
      "Kickoff call, to doDana Okafor · Due Dec 27 · Already on the matter",
    ]);
    expect(host.textContent).toContain("Opens once conflicts are cleared and one person is confirmed.");
    const reads = vi.mocked(fetch).mock.calls.length;
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Confirm Dana Okafor"]')!.click());
    await settle();
    expect(confirmStaff).toHaveBeenCalledWith("o1", "dana");
    expect(vi.mocked(fetch).mock.calls.length).toBe(reads + 1);
    expect(refresh).toHaveBeenCalled();
  });

  it("says why the matter can't open yet, and reads the checklist again", async () => {
    answer = signed();
    openMatter.mockResolvedValue({ ok: false, message: "Clear the matter's conflicts before it opens." });
    await render("matter", MATTER);
    await act(async () => button("Open the matter").click());
    await settle();
    expect(notify).toHaveBeenCalledWith("Clear the matter's conflicts before it opens.", { tone: "danger" });
    expect(refresh).not.toHaveBeenCalled();
  });

  it("asks for what opening needs, then opens; and says when it couldn't", async () => {
    answer = signed();
    const needs = { missing: ["fee_terms"], stage: { id: "open", name: "Open" }, expected: "engagement" };
    openMatter.mockResolvedValueOnce({ ok: false, needs }).mockResolvedValueOnce({ ok: true });
    await render("matter", MATTER);
    const asked = () => required.mock.lastCall![0] as { ask: unknown; matter: unknown; choices: unknown; onMoved: () => void; onRefused: () => void };
    const reads = vi.mocked(fetch).mock.calls.length;
    await act(async () => button("Open the matter").click());
    await settle();
    expect(asked()).toMatchObject({ ask: needs, matter: { id: MATTER, name: "Lease renewal" }, choices: CHOICES });
    expect(host.textContent).toContain("Move to Open");
    expect(notify).not.toHaveBeenCalled();
    expect(vi.mocked(fetch).mock.calls.length).toBe(reads);

    // Filled in and moved: the checklist is told, once.
    await act(async () => asked().onMoved());
    await settle();
    expect(openMatter).toHaveBeenCalledTimes(2);
    expect(notify).toHaveBeenCalledWith("Matter opened", undefined);
    expect(host.textContent).not.toContain("Move to Open");

    openMatter.mockResolvedValueOnce({ ok: false, needs });
    await act(async () => button("Open the matter").click());
    await settle();
    await act(async () => asked().onRefused());
    await settle();
    expect(notify).toHaveBeenLastCalledWith(expect.stringContaining("The matter didn't open"), { tone: "danger" });
    expect(openMatter).toHaveBeenCalledTimes(3);
  });

  it("says when it's on hold, and offers nothing to someone who can't confirm", async () => {
    answer = signed({ conflictsOnHold: true, canConfirm: false });
    await render("matter", MATTER);
    expect(host.textContent).toContain("On hold for a conflicts review");
    expect(host.textContent).toContain("Omar Diaz confirms these and opens the matter.");
    expect(host.querySelector('[aria-label^="Confirm"]')).toBeNull();
    expect(button("Open the matter")).toBeUndefined();
  });

  it("goes once the matter is open and every task is done", async () => {
    const all = signed().onboarding!.onboardings[0]!.steps.map((s) => ({ ...s, done: true }));
    answer = signed({ status: "active", steps: all });
    await render("matter", MATTER);
    expect(host.textContent).not.toContain("After signing");
    expect(host.textContent).toContain("Signed by Marcus Hale and Dana Okafor");
  });

  it("says who follows up on an engagement that wasn't signed", async () => {
    answer = { ...LOADED, onboarding: { onboardings: [], followUps: [{ id: "f", outcome: "declined", agreement: { id: "a2", title: "Fee letter" }, person: "Sam Reyes", due: "Dec 25" }] } };
    await render("matter", MATTER);
    expect(host.textContent).toContain("Fee letter was declined.Sam Reyes follows up with the client by Dec 25.");
  });
});
