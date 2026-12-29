// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { MatterDetail, Pipeline, StageKind } from "@/server/crm/matter-record";

/*
 * A matter's stages as buttons. Closing an open matter and opening a closed one again happen on its closing page, once
 * the database says so; a matter still in intake is turned down by its stage.
 */

const push = vi.fn();
const moveMatter = vi.fn(async (): Promise<unknown> => ({ ok: true }));
vi.mock("@/app/(paper)/(app)/matters/actions", () => ({ moveMatter }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }));
vi.mock("./required-dialog", () => ({ RequiredDialog: () => null }));

const { StageTrack } = await import("./stage-track");

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => vi.clearAllMocks());

let root: Root | null = null;
let host: HTMLDivElement;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
});

const stage = (id: string, name: string, kind: StageKind) => ({ id, name, kind, stalledAfterDays: null, required: [] });
const INTAKE: Pipeline = { id: "p1", name: "Intake", kind: "intake", stages: [stage("s-new", "New lead", "active"), stage("s-open", "Open", "open"), stage("s-closed", "Closed", "closed")] };
const matter = (status: MatterDetail["status"], openedOn: string | null) =>
  ({
    id: "00000000-0000-4000-8000-0000000000a1",
    name: "Harbor lease",
    status,
    openedOn,
    closedOn: status === "closed" ? "2026-12-20" : null,
    practiceArea: "Litigation",
    conflictsStatus: "cleared",
    engagementStatus: "signed",
    intakeStageId: { intake: "s-new", open: "s-open", closed: "s-closed" }[status],
    intakeEnteredAt: "2026-12-01T15:00:00Z",
    workStageId: null,
    workEnteredAt: null,
  }) as MatterDetail;

async function press(m: MatterDetail, name: string) {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root!.render(
      <TooltipProvider>
        <StageTrack matter={m} intake={INTAKE} work={null} now="2026-12-25T15:00:00Z" timeZone="America/New_York" choices={{ attorneys: [], practices: [] }} onGoTo={() => {}} />
      </TooltipProvider>,
    ),
  );
  await act(async () => [...host.querySelectorAll("button")].find((b) => b.textContent === name)!.click());
}
const CLOSING = "/matters/00000000-0000-4000-8000-0000000000a1/closing";

it("takes an open matter's closing, and a closed one's opening, to its closing page", async () => {
  moveMatter.mockResolvedValueOnce({ ok: false, reason: "closing" });
  await press(matter("open", "2026-02-01"), "Closed");
  expect(push).toHaveBeenCalledWith(CLOSING);
  act(() => root!.unmount());
  host.remove();
  moveMatter.mockResolvedValueOnce({ ok: false, reason: "reopening" });
  await press(matter("closed", "2026-02-01"), "Open");
  expect(push).toHaveBeenCalledTimes(2);
  expect(host.querySelector('[role="alert"]')).toBeNull();
});

it("closes by its stage, as it always did, while the database has no closing list yet", async () => {
  await press(matter("open", "2026-02-01"), "Closed");
  expect(moveMatter).toHaveBeenCalledWith({ id: matter("open", null).id, stageId: "s-closed", expectedStageId: "s-open" });
  expect(push).not.toHaveBeenCalled();
});

it("turns down a matter that never opened by its stage", async () => {
  await press(matter("intake", null), "Closed");
  expect(moveMatter).toHaveBeenCalledWith({ id: matter("intake", null).id, stageId: "s-closed", expectedStageId: "s-new" });
  expect(push).not.toHaveBeenCalled();
});

it("goes there too when the matter was opened while the page was up", async () => {
  moveMatter.mockResolvedValueOnce({ ok: false, reason: "closing" });
  await press(matter("intake", null), "Closed");
  expect(push).toHaveBeenCalledWith(CLOSING);
});
