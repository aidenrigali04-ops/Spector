// @vitest-environment jsdom
import { consentStanding } from "@spector/core/meetings";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { MeetingParticipant } from "@/server/meetings/queries";

const actions = { addParticipant: vi.fn(), recordConsent: vi.fn(), removeParticipant: vi.fn(), setAttendance: vi.fn() };
vi.mock("@/app/(paper)/(app)/meetings/actions", () => actions);

const { PeopleSection } = await import("./people-section");

beforeAll(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

let root: Root | undefined;
afterEach(() => {
  act(() => root?.unmount());
  document.body.innerHTML = "";
  root = undefined;
  vi.clearAllMocks();
});

const NY = "America/New_York";
const history = [
  { purpose: "transcription" as const, decision: "granted" as const, decidedAt: "2026-12-10T14:55:00Z", noticeVersion: "2026-12", recordedBy: "sam", recordedByName: "Sam Okafor" },
  { purpose: "transcription" as const, decision: "withdrawn" as const, decidedAt: "2026-12-10T15:20:00Z", noticeVersion: "2026-12", recordedBy: "sam", recordedByName: "Sam Okafor" },
];
const person = (over: Partial<MeetingParticipant>): MeetingParticipant => ({
  role: null,
  id: "p",
  userId: null,
  name: "Jordan Acme",
  email: "jordan@acme.example",
  invited: true,
  attendance: "unknown",
  attendanceSource: null,
  attendanceMarkedBy: null,
  attendanceMarkedAt: null,
  consent: consentStanding([]),
  history: [],
  ...over,
});

function render(participants: MeetingParticipant[], organizer = false, started = true) {
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <TooltipProvider>
        <PeopleSection meetingId="m" participants={participants} organizer={organizer} viewerId="viewer" started={started} timeZone={NY} members={[]} />
      </TooltipProvider>,
    ),
  );
  return host;
}

describe("PeopleSection", () => {
  it("counts only those marked attended, never the invited who didn't come", () => {
    const host = render([
      person({ id: "a", name: "Jordan Acme", attendance: "attended", attendanceSource: "organizer", attendanceMarkedBy: "Sam Okafor", attendanceMarkedAt: "2026-12-10T16:00:00Z" }),
      person({ id: "b", name: "Riley Acme", attendance: "absent", attendanceSource: "organizer", attendanceMarkedBy: "Sam Okafor", attendanceMarkedAt: "2026-12-10T16:00:00Z" }),
      person({ id: "c", name: "Casey Acme" }),
      person({ id: "d", name: "Late banker", invited: false }),
    ]);
    expect(host.textContent).toContain("3 invited · 1 attended");
    expect(host.textContent).toContain("Joined late, not invited");
    expect(host.textContent).toContain("Marked by Sam Okafor");
  });

  it("shows a withdrawn consent as withdrawn, with its time, and no record as no consent", () => {
    const host = render([person({ history, consent: consentStanding(history) })]);
    expect(host.textContent).toContain("Transcription: Withdrawn Dec 10, 10:20 AM");
    expect(host.textContent).toContain("AI use: No consent recorded");
  });

  it("before the meeting, says how many have agreed to each purpose", () => {
    const agreed = [history[0]!];
    const host = render([person({ id: "a", history: agreed, consent: consentStanding(agreed) }), person({ id: "b" })], true, false);
    expect(host.querySelector("[role=status]")?.textContent).toContain("Transcription 1 of 2");
  });

  it("records a withdrawal only where consent stands, and says it doesn't control the meeting app", () => {
    const granted = [history[0]!];
    const host = render([person({ history: granted, consent: consentStanding(granted) })], true);
    const chip = host.querySelector<HTMLButtonElement>("button[aria-label^='Transcription']")!;
    act(() => chip.click());
    expect(document.body.textContent).toContain("It doesn't start or stop recording in your meeting app.");
    expect([...document.querySelectorAll("[role=radio]")].map((b) => b.textContent)).toContain("Withdrew");
    act(() => document.querySelector<HTMLButtonElement>("[role=dialog] button:not([aria-label])")?.click());
  });

  it("offers no withdrawal where nothing was given", () => {
    const host = render([person({})], true);
    act(() => host.querySelector<HTMLButtonElement>("button[aria-label^='Sharing']")!.click());
    expect([...document.querySelectorAll("[role=dialog] [role=radio]")].map((b) => b.textContent)).toEqual(["Agreed", "Refused"]);
  });
});
