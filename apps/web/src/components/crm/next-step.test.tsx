// @vitest-environment jsdom
import type { NextStepAnswer } from "@spector/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { TaskContext } from "./task-sheet";

const createTask = vi.fn();
const deleteTask = vi.fn();
const notify = vi.fn();
vi.mock("@/app/(paper)/(app)/clients/task-actions", () => ({ createTask, deleteTask, editTask: vi.fn(), restoreTask: vi.fn(), setTaskDone: vi.fn() }));
vi.mock("../shell/shell-context", () => ({ useShell: () => ({ notify }) }));
vi.mock("../viewer", () => ({ useViewerOrNull: () => ({ id: "dana" }) }));
const { NextStep, NextStepButton } = await import("./next-step");
const { TaskProvider } = await import("./task-sheet");

/** The next step on a stalled matter: what's shown, and that a task comes of it only when someone presses for one. All invented. */
type Suggested = Extract<NextStepAnswer["step"], { status: "suggested" }>;
const STEP: Suggested = {
  status: "suggested",
  task: "Ask Lena Marsh for the delivery receipts",
  reason: "The firm is waiting for the receipts, to look at again on December 12, 2026.",
  records: [{ kind: "waiting", title: "Signed delivery receipts", of: "Matter 2026-0009", href: "/matters/m1" }],
  unsure: [],
  open: null,
};

let root: Root;
let host: HTMLElement;
let n = 0;
const changed = vi.fn();
const opened = vi.fn();
const fetched = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const answers = (step: object, notRead: string[] = []) => fetched.mockImplementation(async () => Response.json({ step, notRead }));
const context: TaskContext = { target: { object: "matter", id: "m1" }, subject: "Tidewell lease renewal", matters: [] };

const show = (card = false) =>
  act(async () =>
    root.render(
      <TooltipProvider>
        <TaskProvider members={[{ id: "dana", name: "Dana Okafor" }]} viewerId="dana" timeZone="America/New_York" onChanged={changed}>
          {card ? <NextStepButton matterId={`m${n}`} name="Tidewell lease renewal" tabStop onOpen={opened} /> : null}
          <NextStep matterId={`m${n}`} viewerId="dana" timeZone="America/New_York" context={context} />
        </TaskProvider>
      </TooltipProvider>,
    ),
  );
const page = () => document.body.textContent ?? "";
const button = (name: string) => [...document.querySelectorAll<HTMLElement>("button")].find((b) => (b.getAttribute("aria-label") ?? b.textContent)?.trim() === name);
const click = (name: string) => act(async () => button(name)!.click());
const suggested = async (step: object = STEP, notRead: string[] = []) => {
  answers(step, notRead);
  await show();
  await click("Suggest a next step");
};

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  n++;
  vi.clearAllMocks();
  createTask.mockResolvedValue({ ok: true, id: "t1" });
  deleteTask.mockResolvedValue({ ok: true, id: "t1" });
  vi.stubGlobal("fetch", fetched);
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("a next step", () => {
  it("is asked for only when someone presses, and shows the step, why, and where that's from", async () => {
    await show();
    expect(page()).toContain("This matter has stalled.");
    expect(fetched).not.toHaveBeenCalled();
    await suggested(STEP, ["Meetings couldn't be read just now."]);
    expect(fetched).toHaveBeenCalledWith("/api/crm/next-step", expect.objectContaining({ body: JSON.stringify({ id: `m${n}` }) }));
    for (const said of [STEP.task, STEP.reason, "Signed delivery receipts", "Meetings couldn't be read just now."]) expect(page()).toContain(said);
    expect(createTask).not.toHaveBeenCalled();
  });

  it("becomes a task of theirs in one press, with the reason in its notes, and can be undone", async () => {
    await suggested();
    await click("Add as a task");
    expect(createTask).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ title: STEP.task, notes: `Suggested by Spector: ${STEP.reason}`, assigneeId: "dana", target: context.target, reminder: "none", dueAt: expect.stringMatching(/^\d{4}-/) }));
    expect(changed).toHaveBeenCalledTimes(1);
    expect(page()).not.toContain(STEP.task);
    const [said, { undo }] = notify.mock.calls[0]!;
    expect(said).toMatch(/^Task created for you, due /);
    expect(await undo.run()).toBe(true);
    expect(deleteTask).toHaveBeenCalledWith("t1");
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it("stays when the task couldn't be made, which is said", async () => {
    createTask.mockResolvedValue({ ok: false, message: "You can't add a task here." });
    await suggested();
    await click("Add as a task");
    expect(notify).toHaveBeenCalledWith("You can't add a task here.", { tone: "danger" });
    createTask.mockRejectedValue(new Error("offline"));
    await click("Add as a task");
    expect(notify).toHaveBeenLastCalledWith("Couldn't create the task. Try again.", { tone: "danger" });
    expect(page()).toContain(STEP.task);
    expect(changed).not.toHaveBeenCalled();
  });

  it("opens as a new task to change first, and saves none by itself", async () => {
    await suggested();
    await click("Change it first");
    expect(document.querySelector<HTMLInputElement>('[role="dialog"] input')!.value).toBe(STEP.task);
    expect(document.querySelector<HTMLTextAreaElement>('[role="dialog"] textarea')!.value).toBe(`Suggested by Spector: ${STEP.reason}`);
    expect(createTask).not.toHaveBeenCalled();
  });

  it("that's an open task already says which, and offers none", async () => {
    await suggested({ ...STEP, open: { kind: "task", title: "Call Lena Marsh", of: "Matter 2026-0009", href: "/tasks/t9" } });
    expect(page()).toContain("There's an open task for this already:");
    expect(page()).toContain("Call Lena Marsh");
    expect(button("Add as a task")).toBeUndefined();
    expect(button("Change it first")).toBeUndefined();
  });

  it("marks what isn't in the records it names", async () => {
    await suggested({ ...STEP, unsure: ["December 14"] });
    expect(page()).toContain("Check against where it comes from: December 14");
  });

  it.each([
    [{ status: "nothing" }, "Nothing on file shows what's holding this matter up.", false],
    [{ status: "unbacked" }, "couldn't show where it comes from", true],
    [{ status: "refused" }, "Spector couldn't suggest a next step.", true],
  ])("says what came of it when there's none: %j", async (step, says, again) => {
    await suggested(step);
    expect(page()).toContain(says);
    expect(button("Add as a task")).toBeUndefined();
    expect(Boolean(button("Try again"))).toBe(again);
  });

  it("says what went wrong, and doesn't offer another try once the matter has moved", async () => {
    fetched.mockImplementation(async () => Response.json({ error: "Spector is busy." }, { status: 503 }));
    await show();
    await click("Suggest a next step");
    expect(page()).toContain("Spector is busy.");
    fetched.mockImplementation(async () => Response.json({ error: "This matter isn't stalled any more." }, { status: 404 }));
    await click("Try again");
    expect(page()).toContain("This matter isn't stalled any more.");
    expect(button("Try again")).toBeUndefined();
  });
});

describe("on a stalled card", () => {
  it("opens the matter and asks once: an answer that's there shows as it is", async () => {
    answers(STEP);
    await show(true);
    await click("Next step for Tidewell lease renewal");
    expect(opened).toHaveBeenCalledTimes(1);
    expect(page()).toContain(STEP.task);
    await click("Next step for Tidewell lease renewal");
    expect(opened).toHaveBeenCalledTimes(2);
    expect(fetched).toHaveBeenCalledTimes(1);
  });
});
