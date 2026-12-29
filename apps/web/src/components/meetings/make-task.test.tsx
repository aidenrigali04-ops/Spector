// @vitest-environment jsdom
import { addDays, zonedParts, zonedTime } from "@spector/core";
import { act, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";

const actions = { makeTaskFromNote: vi.fn() };
vi.mock("@/app/(paper)/(app)/meetings/actions", () => actions);

const { MakeTask } = await import("./make-task");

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
const M = "m1";
const ITEM = { id: "t1", title: "Send the scheduling letter", owner: "Priya Natarajan", dueAt: "2027-01-04T14:00:00Z", done: false, commitment: "firm" as const };

function render(text = "Send the scheduling letter\nand copy the client", proposed?: ComponentProps<typeof MakeTask>["proposed"]) {
  const onClose = vi.fn();
  const onMade = vi.fn();
  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() =>
    root!.render(
      <TooltipProvider>
        <MakeTask
          meetingId={M}
          noteId="n1"
          text={text}
          proposed={proposed}
          members={[
            { id: "dana", name: "Dana Okafor" },
            { id: "priya", name: "Priya Natarajan" },
          ]}
          viewerId="dana"
          timeZone={NY}
          onClose={onClose}
          onMade={onMade}
        />
      </TooltipProvider>,
    ),
  );
  return { onClose, onMade };
}
const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("[role=dialog] button")].find((b) => b.textContent === name);
const click = async (name: string) => {
  await act(async () => button(name)!.click());
};

describe("MakeTask", () => {
  it("quotes the words, titles the task from the first line, and makes it due tomorrow at 9 on the firm's clocks", async () => {
    actions.makeTaskFromNote.mockResolvedValue({ ok: true, id: "t9" });
    const { onClose, onMade } = render();
    expect(document.querySelector("[role=dialog] blockquote")?.textContent).toBe("Send the scheduling letter\nand copy the client");
    expect(document.querySelector<HTMLInputElement>("[role=dialog] input:not([type=date])")!.value).toBe("Send the scheduling letter");
    const tomorrow = addDays(zonedParts(new Date(), NY).date, 1);
    expect(document.querySelector<HTMLInputElement>("[role=dialog] input[type=date]")!.value).toBe(tomorrow);
    expect(document.body.textContent).toContain("Everyone who can open this meeting's matter will see it");
    await act(async () => [...document.querySelectorAll<HTMLButtonElement>("[role=radio]")].find((r) => r.textContent === "Client's promise")!.click());
    await click("Make task");
    expect(actions.makeTaskFromNote).toHaveBeenCalledWith({
      meetingId: M,
      noteId: "n1",
      text: "Send the scheduling letter\nand copy the client",
      title: "Send the scheduling letter",
      assigneeId: "dana",
      dueAt: zonedTime(tomorrow, "09:00", NY),
      commitment: "client",
    });
    expect(onMade).toHaveBeenCalledWith("Task made");
    expect(onClose).toHaveBeenCalled();
  });

  it("starts from what Spector read, and leaves empty a day that has passed, or that the notes don't say", async () => {
    actions.makeTaskFromNote.mockResolvedValue({ ok: true, id: "t9" });
    const day = () => document.querySelector<HTMLInputElement>("[role=dialog] input[type=date]")!.value;
    const today = zonedParts(new Date(), NY).date;
    const read = { title: "Send the letter", ownerId: "priya", commitment: "client" as const };
    for (const [said, shown] of [[addDays(today, -1), ""], [null, ""], [today, today]] as const) {
      render("Priya to send the letter", { ...read, day: said });
      expect(day()).toBe(shown);
      if (said !== today) act(() => root!.unmount());
    }
    await click("Make task");
    expect(actions.makeTaskFromNote).toHaveBeenCalledWith(
      expect.objectContaining({ text: "Priya to send the letter", title: "Send the letter", assigneeId: "priya", dueAt: zonedTime(today, "09:00", NY), commitment: "client" }),
    );
  });

  it("shows the task already made from these words, and offers nothing to make", async () => {
    actions.makeTaskFromNote.mockResolvedValue({ ok: false, message: "These words are already a task.", existing: ITEM });
    const { onMade } = render();
    await click("Make task");
    const status = document.querySelector("[role=dialog] [role=status]")!.textContent;
    expect(status).toContain("These words are already a task.");
    expect(status).toContain("Send the scheduling letter: Priya Natarajan, due Mon, Jan 4");
    expect(button("Make task")).toBeUndefined();
    expect(button("Link it")).toBeUndefined();
    expect(button("Done")).toBeDefined();
    expect(onMade).not.toHaveBeenCalled();
  });

  it("offers a task like it on the matter: link it, or make a new one anyway", async () => {
    actions.makeTaskFromNote.mockResolvedValueOnce({ ok: false, message: "A task like this is already on the matter.", similar: ITEM });
    const { onMade } = render();
    await click("Make task");
    expect(document.querySelector("[role=dialog] [role=status]")!.textContent).toContain("Link it to these words, or make a new one anyway.");
    actions.makeTaskFromNote.mockResolvedValueOnce({ ok: false, message: "That task is on another matter. Link a task on the meeting's matter, or make a new one." });
    await click("Link it");
    expect(actions.makeTaskFromNote).toHaveBeenLastCalledWith(expect.objectContaining({ linkTo: "t1" }));
    expect(document.querySelector("[role=dialog] [role=alert]")!.textContent).toBe("That task is on another matter. Link a task on the meeting's matter, or make a new one.");
    actions.makeTaskFromNote.mockResolvedValueOnce({ ok: true, id: "t2" });
    await click("Make a new task");
    expect(actions.makeTaskFromNote).toHaveBeenLastCalledWith(expect.objectContaining({ anyway: true }));
    expect(onMade).toHaveBeenCalledWith("Task made");
  });

  it("puts a title or due date problem on its field", async () => {
    actions.makeTaskFromNote.mockResolvedValue({ ok: false, field: "title", message: "Give the task a title." });
    render();
    await click("Make task");
    const title = document.querySelector<HTMLInputElement>("[role=dialog] input:not([type=date])")!;
    expect(title.getAttribute("aria-invalid")).toBe("true");
    expect(document.body.textContent).toContain("Give the task a title.");
    expect(document.querySelector("[role=dialog] [role=alert]")?.textContent ?? "").not.toBe("Give the task a title.");
  });
});
