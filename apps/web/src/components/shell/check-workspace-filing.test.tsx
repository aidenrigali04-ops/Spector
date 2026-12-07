// @vitest-environment jsdom
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cite, runEvents } from "@/components/results/test-run";
import type { CheckRecord } from "@/lib/check-record";
import { reduceRun } from "@spector/core";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => "/checks/run_1" }));
vi.mock("./app-frame", () => ({ AppFrame: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock("./chat-column", () => ({ ChatColumn: ({ children, composer }: { children: ReactNode; composer: ReactNode }) => <>{composer}{children}</> }));
const composerProps = vi.hoisted(() => ({ running: undefined as boolean | undefined }));
vi.mock("@/components/composer/composer", () => ({
  Composer: (p: { running: boolean }) => {
    composerProps.running = p.running;
    return null;
  },
}));
vi.mock("@/components/results/answer-card", () => ({ AnswerCard: () => <p>answer</p> }));
vi.mock("@/components/results/sent-line", () => ({ SentLine: () => null }));
vi.mock("@/lib/use-chat", () => ({ handOff: () => {}, startChat: async () => ({ ok: false, message: "" }) }));
vi.mock("@/app/checks/actions", () => ({ fileCheckAction: vi.fn(), filingTargets: vi.fn(async () => []) }));
const member = vi.hoisted(() => ({ current: null as null | { name: string } }));
vi.mock("./member-block", () => ({ useMember: () => member.current }));
const phase = vi.hoisted(() => ({ current: "done" as "done" | "checking" }));
const events = runEvents([cite("a", "verified")]);
vi.mock("@/lib/use-check-session", () => ({
  useCheckSession: () => ({
    run: { id: "run_1", name: "Smith brief.docx", pasted: false, size: 10, mode: "quick" },
    ready: true,
    phase: phase.current,
    starting: false,
    notice: null,
    canRetry: false,
    reset: () => {},
    view: reduceRun(events),
    events,
    documentText: null,
    live: false,
    problem: null,
  }),
}));

const { CheckWorkspace } = await import("./check-workspace");

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
  member.current = null;
  phase.current = "done";
});

const NAV = { checksOn: true, history: true, foundation: true, chatOn: false };
const record = (extra: Partial<CheckRecord>): CheckRecord => ({
  id: "run_1",
  documentName: "Smith brief.docx",
  pasted: false,
  mode: "quick",
  state: "finished",
  startedAt: "2026-12-06T14:14:00.000Z",
  finishedAt: "2026-12-06T14:15:00.000Z",
  counts: null,
  summary: null,
  ...extra,
});
const text = (t: string) => [...document.querySelectorAll("button, a")].find((b) => b.textContent?.trim() === t);

function mount(initial?: CheckRecord) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(<CheckWorkspace runId="run_1" initial={initial} nav={NAV} />));
}

describe("filing from the check's action row", () => {
  it("offers File to a matter beside Delete for a member's own check", () => {
    member.current = { name: "Dana Okafor" };
    mount(record({ mine: true, matter: null }));
    expect(text("File to a matter")).toBeDefined();
    expect(text("Delete")).toBeDefined();
  });

  it("shows where it is filed, with Move", () => {
    member.current = { name: "Dana Okafor" };
    mount(record({ mine: true, matter: { id: "m1", name: "Bellhaven contract dispute" } }));
    expect(text("Filed to Bellhaven contract dispute")!.getAttribute("href")).toBe("/matters/m1");
    expect(text("Move")).toBeDefined();
  });

  it("a visitor sees no File to a matter", () => {
    mount(record({ mine: true, matter: null }));
    expect(text("File to a matter")).toBeUndefined();
    expect(text("Delete")).toBeDefined();
  });

  it("a colleague's check keeps the report and where it is filed, without Delete, File or Move", () => {
    member.current = { name: "Priya Natarajan" };
    mount(record({ mine: false, matter: { id: "m1", name: "Bellhaven contract dispute" } }));
    expect(text("Filed to Bellhaven contract dispute")).toBeDefined();
    expect(text("Print or save as PDF")).toBeDefined();
    expect(text("Delete")).toBeUndefined();
    expect(text("Move")).toBeUndefined();
    expect(text("File to a matter")).toBeUndefined();
  });

  it("a colleague's running check offers no Stop", () => {
    member.current = { name: "Priya Natarajan" };
    phase.current = "checking";
    mount(record({ mine: false, state: "running", finishedAt: null }));
    expect(composerProps.running).toBe(false);
    act(() => root!.unmount());
    root = undefined;
    mount(record({ mine: true, state: "running", finishedAt: null }));
    expect(composerProps.running).toBe(true);
  });
});
