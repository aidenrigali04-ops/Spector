// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { InquiryView } from "@/server/intake";
import { TooltipProvider } from "@/components/ui";

const reviewIntake = vi.fn();
vi.mock("@/app/(paper)/(app)/clients/intake-actions", () => ({ reviewIntake }));

const { InquiryPanel } = await import("./inquiry-panel");

// Invented people and matters.
const BASE: InquiryView = {
  id: "00000000-0000-4000-8000-0000000003f1",
  source: "form",
  kind: "person",
  name: "Marla Quince",
  email: "marla@example.com",
  phone: null,
  summary: "A dispute with my builder.",
  otherParties: ["Stonecraft Builders"],
  partyRoles: {},
  form: null,
  answers: [],
  possibleConflict: true,
  matchesClient: true,
  review: "pending",
  reviewedBy: null,
  reviewedAt: null,
  createdAt: "2026-12-20T15:00:00.000Z",
  searches: [
    {
      query: "Marla Quince",
      hits: [{ kind: "client", id: "c1", name: "Marla Quince", status: "client", role: null, matter: null, deleted: false, removed: false }],
    },
    { query: "Stonecraft Builders", hits: [] },
  ],
  hidden: 0,
  booked: null,
};

let root: Root | null = null;
let host: HTMLDivElement;
const onChanged = vi.fn();

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
  reviewIntake.mockReset();
  onChanged.mockReset();
});

function render(inquiry: InquiryView) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <TooltipProvider>
        <InquiryPanel inquiry={inquiry} timeZone="America/New_York" readOnly={false} onChanged={onChanged} />
      </TooltipProvider>,
    ),
  );
}

const button = (text: string) => [...host.querySelectorAll("button")].find((b) => b.textContent?.trim() === text)!;

describe("the inquiry on a lead's record", () => {
  it("shows what was asked, each name searched, and flags a client match without merging", () => {
    render(BASE);
    expect(host.textContent).toContain("A dispute with my builder.");
    expect(host.textContent).toContain("This may be an existing client");
    expect(host.textContent).toContain("Marla Quince · the inquirer · 1 match");
    expect(host.textContent).toContain("Stonecraft Builders · named by the inquirer · no matches you can see");
    expect(host.textContent).toContain("Conflict check to review");
  });

  it("lists what they answered on the firm's own form, and who they said each name is", () => {
    render({
      ...BASE,
      form: "Construction",
      partyRoles: { "Stonecraft Builders": "My builder" },
      answers: [
        { id: "kind", type: "many", question: "What went wrong?", answer: ["Delays", "Unfinished work"] },
        { id: "date", type: "date", question: "When did work stop?", answer: ["2026-11-01"] },
      ],
    });
    expect(host.textContent).toContain("Construction form");
    expect([...host.querySelectorAll("dt")].map((d) => [d.textContent, d.nextElementSibling?.textContent])).toEqual([
      ["What went wrong?", "Delays, Unfinished work"],
      ["When did work stop?", "November 1, 2026"],
    ]);
    expect(host.textContent).toContain("Stonecraft Builders · named by the inquirer as “My builder” · no matches you can see");
  });

  it("answers the check and reads the record again", async () => {
    reviewIntake.mockResolvedValue({ ok: true });
    render(BASE);
    await act(async () => button("No conflict").click());
    expect(reviewIntake).toHaveBeenCalledWith(BASE.id, "clear");
    expect(onChanged).toHaveBeenCalled();
  });

  it("won't offer No conflict to someone who can't see every match", () => {
    render({ ...BASE, hidden: 2 });
    expect(host.textContent).toContain("2 more matches are on matters you can't see.");
    expect(button("No conflict").disabled).toBe(true);
    expect(button("Conflict found").disabled).toBe(false);
  });

  it("says who answered", () => {
    render({ ...BASE, review: "conflict", reviewedBy: "Dana Okafor", reviewedAt: "2026-12-20T16:30:00.000Z" });
    expect(host.textContent).toContain("Conflict found");
    expect(host.textContent).toContain("Answered by Dana Okafor, Dec 20, 2026, 11:30 AM");
    expect(button("Conflict found").disabled).toBe(true);
  });

  it("shows the consultation the inquirer booked, linked to its day on Calendar (Slice 2)", () => {
    render({ ...BASE, booked: { startsAt: "2026-12-22T14:30:00.000Z", endsAt: "2026-12-22T15:00:00.000Z", timeZone: "America/New_York" } });
    const line = host.querySelector("[data-booked]")!;
    expect(line.textContent).toContain("Consultation booked from the form: Tue, Dec 22, 9:30 – 10 AM");
    expect(line.querySelector("a")?.getAttribute("href")).toBe("/calendar?date=2026-12-22");
    act(() => root?.unmount());
    host.remove();
    render(BASE);
    expect(host.querySelector("[data-booked]")).toBeNull();
  });
});
