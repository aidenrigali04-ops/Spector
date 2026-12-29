// @vitest-environment jsdom
import type { LogChange, LogDraft } from "@spector/core";
import type { ProposedTask } from "@spector/core/meetings";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { LogChoices } from "@/server/crm/client-record";

const logActivity = vi.fn();
const logWithParts = vi.fn();
const notify = vi.fn();
vi.mock("@/app/(paper)/(app)/clients/activity-actions", () => ({ logActivity, logWithParts }));
vi.mock("@/app/(paper)/(app)/clients/property-actions", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("../shell/shell-context", () => ({ useShell: () => ({ notify }) }));

const { ActivityProvider, useActivityActions } = await import("./log-sheets");

/** Tidying a call's notes as it's logged: what's shown, what starts ticked, and what goes with the call. All invented. */
const DANA = "00000000-0000-4000-8000-0000000000d1";
const SAM = "00000000-0000-4000-8000-0000000000d2";
const MARCUS = "00000000-0000-4000-8000-0000000000e1";
const TYPED = "marcus called re hearing. new cell 206 555 0177. he'll send receipts fri";
const WRITTEN = "Marcus called about the hearing. His cell is now 206 555 0177.";
const LINE = { label: "Line 1", note: "log", index: 0, text: TYPED, of: "mine" as const, by: "Dana Okafor" };

const task = (over: Partial<ProposedTask>): ProposedTask => ({ text: "Confirm the hearing room", from: [LINE], unsure: [], words: "re hearing", who: null, whose: "firm", owner: null, due: null, ...over });
const change = (over: Partial<LogChange>): LogChange => ({ key: "k-phone", object: "person", id: MARCUS, property: "phone", label: "Phone", of: "Marcus Hale", type: "phone", was: null, value: "206 555 0177", words: "new cell 206 555 0177", from: 0, ...over });
const read = (over: Partial<Extract<LogDraft, { status: "read" }>> = {}): LogDraft => ({
  status: "read",
  note: { text: WRITTEN, unsure: [], lost: [], leftOut: [] },
  tasks: [task({ owner: { id: SAM, name: "Sam Reyes" } }), task({ text: "Send the receipts", who: "Marcus", whose: "client", words: "he'll send receipts fri", due: { words: "fri", day: "2099-01-02" } })],
  changes: [change({})],
  unmentioned: [],
  ...over,
});

let root: Root;
let host: HTMLElement;
let n = 0;
const fetched = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const answers = (draft: object, status = 200) => fetched.mockImplementation(async () => Response.json(draft, { status }));

const Opener = () => {
  const actions = useActivityActions()!;
  return (
    <>
      <button onClick={() => actions.log("call")}>open call</button>
      <button onClick={() => actions.log("note")}>open note</button>
      <button onClick={() => actions.log("meeting")}>open meeting</button>
    </>
  );
};
const CHOICES: LogChoices = { matters: [], people: [{ id: MARCUS, name: "Marcus Hale", phone: null }], members: [{ id: DANA, name: "Dana Okafor" }, { id: SAM, name: "Sam Reyes" }], viewerId: DANA, tidy: true };
const show = (choices: LogChoices = CHOICES) =>
  act(() =>
    root.render(
      <TooltipProvider>
        <ActivityProvider target={{ object: "client", id: `c${n}` }} subject={{ name: "Bellhaven", phone: null }} choices={choices} timeZone="America/New_York" onChanged={() => {}}>
          <Opener />
        </ActivityProvider>
      </TooltipProvider>,
    ),
  );
const page = () => document.body.textContent ?? "";
const named = (selector: string, name: string) => [...document.querySelectorAll<HTMLElement>(selector)].find((b) => (b.getAttribute("aria-label") ?? b.textContent)?.trim() === name);
const button = (name: string) => named("button", name);
const click = (el: HTMLElement | undefined) => act(async () => el!.click());
const labelled = (name: string) => document.querySelector<HTMLInputElement>(`[aria-label="${name}"]`)!;
const box = () => document.querySelector("textarea")!;
const type = (el: HTMLInputElement | HTMLTextAreaElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
const ticked = (el: HTMLElement) => el.getAttribute("aria-checked");
const phoneBox = () => [...document.querySelectorAll<HTMLElement>('[role="checkbox"]')].find((c) => document.querySelector(`label[for="${c.id}"]`)?.textContent === "Phone for Marcus Hale")!;
const submit = () => click(document.querySelector<HTMLElement>('button[type="submit"]')!);
const tidy = async (draft: LogDraft, typed = TYPED) => {
  answers(draft);
  await click(button("open call"));
  await type(box(), typed);
  await click(button("Tidy with Spector"));
};

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  n++;
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  vi.stubGlobal("fetch", fetched);
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  logActivity.mockReset().mockResolvedValue({ ok: true, id: "a1" });
  logWithParts.mockReset().mockResolvedValue({ ok: true, id: "a1" });
  notify.mockReset();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  fetched.mockReset();
});

describe("where it's offered", () => {
  it("is offered for a call once something is typed, and asks nothing by itself", async () => {
    show();
    await click(button("open call"));
    expect(button("Tidy with Spector")).toBeUndefined();
    await type(box(), TYPED);
    expect(button("Tidy with Spector")).toBeDefined();
    expect(fetched).not.toHaveBeenCalled();
  });

  it("isn't for a note, or where the client declined AI use", async () => {
    show();
    await click(button("open note"));
    await type(box(), TYPED);
    expect(button("Tidy with Spector")).toBeUndefined();
    act(() => root.unmount());
    root = createRoot(host);
    show({ ...CHOICES, tidy: false });
    await click(button("open call"));
    await type(box(), TYPED);
    expect(button("Tidy with Spector")).toBeUndefined();
  });

  it("sends what's typed, and who and what the call is about", async () => {
    show();
    await tidy(read());
    const [url, init] = fetched.mock.calls[0]!;
    expect(url).toBe("/api/crm/log-notes");
    expect(JSON.parse(String(init.body))).toMatchObject({ kind: "call", target: { object: "client", id: `c${n}` }, matterId: null, personId: null, title: "", notes: TYPED });
  });
});

describe("what comes back", () => {
  it("shows the notes written out, with what was typed one press away, and both can be edited", async () => {
    show();
    await tidy(read());
    expect(box().value).toBe(WRITTEN);
    await type(box(), `${WRITTEN} He sounded tired.`);
    await click(named('[role="radio"]', "As typed"));
    expect(box().value).toBe(TYPED);
    await click(named('[role="radio"]', "Tidied"));
    expect(box().value).toBe(`${WRITTEN} He sounded tired.`);
  });

  it("ticks tasks and what fills something empty, and names them above the button", async () => {
    show();
    await tidy(read());
    expect(ticked(labelled("Save task 1"))).toBe("true");
    expect(ticked(phoneBox())).toBe("true");
    expect(page()).toContain("Saves the call, 2 tasks, and a new phone number for Marcus Hale.");
    expect(labelled("Task 2").value).toBe("Marcus: send the receipts");
    expect(labelled("Due date of task 2").value).toBe("2099-01-02");
    await click(labelled("Save task 1"));
    await click(phoneBox());
    expect(page()).toContain("Saves the call and 1 task.");
  });

  it("leaves a change unticked when it replaces something, or the notes give two answers", async () => {
    show();
    await tidy(
      read({
        tasks: [],
        changes: [
          change({ was: "206 555 0100" }),
          change({ key: "k-mail", property: "email", label: "Email", type: "email", value: "m@bellhaven.example", words: "m@", others: [{ value: "marcus@bellhaven.example", words: "or marcus@", from: 0 }] }),
        ],
      }),
    );
    expect(document.querySelectorAll('[role="checkbox"][aria-checked="true"]')).toHaveLength(0);
    expect(page()).not.toContain("Saves the call");
    expect(page()).toContain("206 555 0100");
    // Choosing one of two is saying yes to it.
    await click(document.querySelectorAll<HTMLElement>('[aria-label="Email for Marcus Hale"] [role="radio"]')[1]);
    expect(page()).toContain("Saves the call and a new email for Marcus Hale.");
    await submit();
    expect(logWithParts.mock.calls[0]![1]).toEqual({ tasks: [], changes: [{ object: "person", id: MARCUS, property: "email", expected: null, value: "marcus@bellhaven.example" }] });
  });

  it("says which of two answers is the one on file, and leaves an amount of money for a person to tick", async () => {
    show();
    await tidy(
      read({
        tasks: [],
        changes: [
          change({ was: "206 555 0100", value: "(206) 555-0100", words: "still on 0100", others: [{ value: "206 555 0177", words: "or 0177", from: 0 }] }),
          change({ key: "k-rate", property: "properties.hourly_rate", label: "Hourly rate", type: "money", value: 450, words: "450 an hour" }),
        ],
      }),
    );
    expect([...document.querySelectorAll('[aria-label="Phone for Marcus Hale"] label')].map((l) => l.textContent?.includes("on file now"))).toEqual([true, false]);
    expect(document.querySelectorAll('[role="checkbox"][aria-checked="true"]')).toHaveLength(0);
    expect(page()).toContain("$450");
  });

  it("says where the tidied notes and what was typed part ways, until it's put right", async () => {
    show();
    await tidy(read({ note: { text: WRITTEN, unsure: [], lost: ["fri"], leftOut: [] }, unmentioned: ["Sam Reyes"] }));
    expect(page()).toContain("In what you typed, and not here: fri");
    expect(page()).toContain("Sam Reyes is mentioned in what you typed, and not here, so they won't be told.");
    await type(box(), `${WRITTEN} He'll send receipts fri. @Sam Reyes`);
    expect(page()).not.toContain("and not here");
  });

  it("says when the notes changed after they were read", async () => {
    show();
    await tidy(read({ note: null }));
    expect(box().value).toBe(TYPED);
    expect(page()).toContain("Spector couldn't write these notes out, so they're as you typed them.");
    expect(page()).not.toContain("You've changed this call");
    await type(box(), `${TYPED}. also asked about fees`);
    expect(page()).toContain("You've changed this call since Spector read its notes.");
  });

  it("doesn't offer to write over tidied notes that were changed by hand", async () => {
    show();
    await tidy(read());
    expect(button("Tidy again")).toBeDefined();
    await type(box(), `${WRITTEN} He sounded tired.`);
    expect(button("Tidy again")).toBeUndefined();
    await click(named('[role="radio"]', "As typed"));
    expect(button("Tidy again")).toBeDefined();
  });

  it.each([
    [{ status: "unbacked" }, 200, "Spector couldn't show where what it wrote comes from", true],
    [{ status: "refused" }, 200, "Spector couldn't read these notes.", true],
    [{ error: "The firm's AI budget for this month is spent." }, 402, "The firm's AI budget for this month is spent.", true],
    [{ error: "This client declined AI use." }, 403, "This client declined AI use.", false],
  ])("says why nothing came of it, leaves the notes alone, and logs the call as typed: %o", async (draft, status, said, again) => {
    answers(draft, status);
    show();
    await click(button("open call"));
    await type(box(), TYPED);
    await click(button("Tidy with Spector"));
    expect(page()).toContain(said);
    expect(box().value).toBe(TYPED);
    expect(Boolean(button("Tidy with Spector"))).toBe(again);
    await submit();
    expect(logActivity).toHaveBeenCalledWith(expect.objectContaining({ body: TYPED }));
    expect(logWithParts).not.toHaveBeenCalled();
  });

  it("can be stopped", async () => {
    show();
    fetched.mockImplementation((_, init) => new Promise((_, no) => init.signal!.addEventListener("abort", () => no(new DOMException("stopped", "AbortError")))));
    await click(button("open call"));
    await type(box(), TYPED);
    await click(button("Tidy with Spector"));
    expect(page()).toContain("Reading your notes…");
    await click(button("Stop"));
    expect(page()).toContain("Stopped.");
    expect(box().value).toBe(TYPED);
  });
});

describe("when the notes can't be read", () => {
  const NAMES = "This names Ridgeway Holdings LLC, a client who declined AI use, so Spector didn't read it. Take it out, then ask again.";
  const NOTES = `${TYPED}\n\nask Ridgeway Holdings LLC for the same  `;
  const titleBox = () => [...document.querySelectorAll("label")].find((l) => l.textContent?.startsWith("Title"))!.control as HTMLInputElement;
  const refuse = async (kind: "call" | "meeting" = "call") => {
    show();
    answers({ error: NAMES }, 403);
    await click(button(`open ${kind}`));
    if (kind === "meeting") await type(titleBox(), "Ridgeway Holdings LLC");
    await type(box(), NOTES);
    await click(button("Tidy with Spector"));
    expect(document.querySelector('[role="status"]')!.textContent).toBe(NAMES);
  };

  it("leaves them in the box as they were typed, and logs the call with them", async () => {
    await refuse();
    expect(box().value).toBe(NOTES);
    expect(box().disabled || box().readOnly).toBe(false);
    await submit();
    expect(logWithParts).not.toHaveBeenCalled();
    expect(logActivity).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(logActivity.mock.calls[0])).toContain(JSON.stringify(NOTES).slice(1, -1));
  });

  it("offers to read them again once they've changed, and not before", async () => {
    await refuse();
    expect(button("Tidy with Spector")).toBeUndefined();
    await type(box(), TYPED);
    answers(read());
    await click(button("Tidy with Spector"));
    expect(JSON.parse(String(fetched.mock.lastCall![1].body))).toMatchObject({ notes: TYPED });
    expect(box().value).toBe(WRITTEN);
    expect(page()).not.toContain("declined AI use");
  });

  it("and once a meeting's title has", async () => {
    await refuse("meeting");
    expect(button("Tidy with Spector")).toBeUndefined();
    await type(titleBox(), "The lease");
    expect(button("Tidy with Spector")).toBeDefined();
    expect(box().value).toBe(NOTES);
  });
});

describe("saving", () => {
  it("logs the call with what's ticked, and says what went with it", async () => {
    show();
    await tidy(read());
    await type(labelled("Task 1"), "Confirm the room with the clerk");
    await click(labelled("Save task 2"));
    await submit();
    expect(logActivity).not.toHaveBeenCalled();
    const [input, parts] = logWithParts.mock.calls[0]!;
    expect(input).toMatchObject({ kind: "call", body: WRITTEN });
    expect(parts).toEqual({
      tasks: [{ title: "Confirm the room with the clerk", day: null, assigneeId: SAM, commitment: "firm" }],
      changes: [{ object: "person", id: MARCUS, property: "phone", expected: null, value: "206 555 0177" }],
    });
    expect(notify).toHaveBeenCalledWith("Call logged, with 1 task and 1 change");
  });

  it("is only a call when nothing is ticked, or all of it is put aside", async () => {
    show();
    await tidy(read());
    await click(button("Save none of these"));
    expect(document.querySelectorAll('[role="checkbox"]')).toHaveLength(0);
    await submit();
    expect(logActivity).toHaveBeenCalledWith(expect.objectContaining({ body: WRITTEN }));
    expect(logWithParts).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith("Call logged");
  });

  it("puts what couldn't be saved on its own row, by the row and not its place among those ticked", async () => {
    show();
    await tidy(read());
    await click(labelled("Save task 1"));
    logWithParts.mockResolvedValue({ ok: false, part: { kind: "task", at: 0 }, message: "Whoever has this left the firm. Choose someone else." });
    await submit();
    expect(document.querySelector('[data-part="task-1"] [role="alert"]')?.textContent).toBe("Whoever has this left the firm. Choose someone else.");
    expect(document.querySelector('[data-part="task-0"] [role="alert"]')).toBeNull();
    expect(notify).not.toHaveBeenCalled();
  });

  it("doesn't send a task with no title", async () => {
    show();
    await tidy(read());
    await type(labelled("Task 2"), "  ");
    await submit();
    expect(logWithParts).not.toHaveBeenCalled();
    expect(document.querySelector('[data-part="task-1"] [role="alert"]')?.textContent).toBe("Give the task a title, or untick it.");
    expect(document.activeElement).toBe(labelled("Task 2"));
  });

  it("keeps what was read, and what was ticked, when the sheet is closed unsaved", async () => {
    show();
    await tidy(read());
    await click(labelled("Save task 1"));
    await click(button("Cancel"));
    expect(document.querySelector("textarea")).toBeNull();
    await click(button("open call"));
    expect(box().value).toBe(WRITTEN);
    expect(ticked(labelled("Save task 1"))).toBe("false");
    expect(page()).toContain("Saves the call, 1 task, and a new phone number for Marcus Hale.");
    expect(fetched).toHaveBeenCalledTimes(1);
  });
});
