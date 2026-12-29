// @vitest-environment jsdom
import { textBody, type ActionItem, type ActionItems, type MessageRow, type MessageTask } from "@spector/core/messages";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { Asking, MessagesApi, Place } from "./use-messages";

/*
 * Action items: what the card offers for each thing to do, what it shows for one that's already a task, and that the
 * task's own dialog starts from it. The route's rules are in server/messages/tasks-route.test.ts.
 */

vi.mock("next/link", () => ({ default: ({ prefetch, ...p }: React.ComponentProps<"a"> & { prefetch?: boolean }) => <a {...p} data-prefetch={String(prefetch)} /> }));
const actions = { loadTaskOptions: vi.fn(), makeTask: vi.fn(), linkTask: vi.fn(), shareTask: vi.fn() };
vi.mock("@/server/messages/task-actions", () => actions);
// The card needs only the task's own card from there, and not what a message is typed and sent with.
vi.mock("./message", () => ({ TaskCard: ({ task }: { task: MessageTask }) => <p>Task card: {task.title}</p> }));
const { MessagesContext } = await import("./use-messages");
const { ActionItemsCard, useActionItems } = await import("./action-items");
const { TaskDialog } = await import("./task-dialog");
const { useSpector } = await import("./spector");

const row = (id: string, text: string, over: Partial<MessageRow> = {}): MessageRow =>
  ({ id, channelId: "c1", authorId: "sam", authorKind: "member", kind: "message", body: textBody(text), bodyText: text, clientMsgId: null, createdAt: "2026-12-28T15:00:00Z", editedAt: null, deletedAt: null, ...over }) as MessageRow;
const ASKED = row("m1", "Priya, can you take 5.1?");
const COURT = row("m2", "The reply brief is due January 22.");
const link = (m: MessageRow) => ({ id: m.id, by: "Sam Reyes", at: "Mon, Dec 28, 10:00 AM", text: m.bodyText });
const REDLINE: ActionItem = { text: "Redline section 5.1", title: "Redline section 5.1", from: [link(ASKED)], unsure: [], owner: { id: "priya", name: "Priya Nair" }, due: { words: "by Thursday", day: "2026-12-31" }, deadline: false };
const BRIEF: ActionItem = { text: "File the reply brief", title: "File the reply brief", from: [link(COURT)], unsure: [], owner: null, due: { words: "January 22", day: "2027-01-22" }, deadline: true };
const found = (items: ActionItem[], over: object = {}): ActionItems => ({ status: "found", items, dropped: 0, since: null, messages: [ASKED, COURT], leftOut: 0, read: { from: null, to: "2026-12-28T20:00:00Z" }, ...over });

const fetched = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const answering = (body: ActionItems | { error: string }, status = 200) => fetched.mockImplementation(async () => Response.json(body, { status }));
const asking = vi.fn<(what: Asking) => void>();
const learn = vi.fn();
const onDone = vi.fn();
let root: Root;
let n = 0;
let me = "";
let api: ReturnType<typeof useActionItems>;
let spector: ReturnType<typeof useSpector>;

const context = (rows: MessageRow[], where: Partial<Place> = {}) =>
  ({
    me: { id: "dana", name: "Dana Okafor" },
    timeZone: "America/New_York",
    now: new Date("2026-12-28T20:00:00Z"),
    rows,
    names: new Map([["sam", "Sam Reyes"]]),
    place: () => ({ id: "c1", kind: "open", title: "#lease", canPost: true, matterId: "matter-1", ...where }),
    learn,
    ask: asking,
  }) as unknown as MessagesApi;
function Here() {
  const todo = useActionItems(me, "c1", null);
  const it = useSpector(me, "c1", null);
  // eslint-disable-next-line react-hooks/globals -- how the tests reach them
  [api, spector] = [todo, it];
  return <ActionItemsCard todo={todo} thread={null} onDone={onDone} />;
}
const draw = (view: React.ReactNode, rows: MessageRow[], where?: Partial<Place>) =>
  act(async () =>
    root.render(
      <TooltipProvider>
        <MessagesContext.Provider value={context(rows, where)}>{view}</MessagesContext.Provider>
      </TooltipProvider>,
    ),
  );
const show = (rows: MessageRow[] = []) => draw(<Here />, rows);
const find = () => act(async () => void (await api.ask()));
const card = () => document.querySelector("section");
const items = () => [...card()!.querySelectorAll("li")];
const button = (name: string) => [...document.querySelectorAll<HTMLElement>("button, a")].find((b) => (b.getAttribute("aria-label") ?? b.textContent?.trim()) === name);

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  vi.clearAllMocks();
  me = `dana${n++}`;
  vi.stubGlobal("fetch", fetched);
  actions.loadTaskOptions.mockResolvedValue({ ok: true, data: { record: null, people: [{ id: "dana", name: "Dana Okafor" }, { id: "priya", name: "Priya Nair" }], open: [] } });
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
});

describe("the card", () => {
  it("offers each as a task filled in, with who, the words for when and the day they come to", async () => {
    answering(found([REDLINE, { ...REDLINE, text: "Call the clerk", title: null, owner: null, due: { words: "soon", day: null } }], { dropped: 1, full: true, since: "Mon, Dec 1, 9:00 AM" }));
    await show();
    await find();
    expect(fetched.mock.calls[0]![0]).toBe("/api/messages/c1/tasks");
    expect(JSON.parse(fetched.mock.calls[0]![1].body as string)).toEqual({ thread: null });
    expect(items()[0]!.textContent).toContain("Priya Nair, “by Thursday”, Thu, Dec 31");
    expect(items()[1]!.textContent).toContain("No owner, “soon”");
    expect(items()[0]!.querySelector("a")!.getAttribute("href")).toBe("/messages/c1?m=m1");
    expect(card()!.textContent).toContain("One item was left out");
    expect(card()!.textContent).toContain("there may be more");
    expect(card()!.textContent).toContain("Spector read back to Mon, Dec 1, 9:00 AM");
    // Kept on the screen, so a task made from one shows here too.
    expect(learn).toHaveBeenCalledWith([ASKED, COURT], []);
    await act(async () => button("Make task: Redline section 5.1")!.click());
    expect(asking.mock.calls[0]![0]).toMatchObject({ about: "task", message: { id: "m1" }, proposed: { title: "Redline section 5.1", ownerId: "priya", day: "2026-12-31" } });
    await act(async () => button("Make task: Call the clerk")!.click());
    expect(asking.mock.calls[1]![0].proposed).toEqual({ title: null, ownerId: null, day: null });
  });

  it("opens Calendar's form for a deadline, on its day", async () => {
    answering(found([BRIEF, { ...BRIEF, text: "Serve the notice", title: null, due: null }]));
    await show();
    await find();
    const params = (name: string) => Object.fromEntries(new URL(button(name)!.getAttribute("href")!, location.origin).searchParams);
    expect(params("Create event: File the reply brief")).toMatchObject({ title: "File the reply brief", kind: "deadline", allDay: "true", start: "2027-01-22", end: "2027-01-23", matter: "matter-1" });
    expect(params("Create event: Serve the notice")).toMatchObject({ title: "The reply brief is due January 22.", kind: "deadline" });
    expect(params("Create event: Serve the notice")).not.toHaveProperty("start");
    expect(button("Make task: File the reply brief")).toBeUndefined();
  });

  it("shows one that's already a task as that task, by its title, or as the only one of its message", async () => {
    const task = (title: string): MessageTask => ({ id: title, title, dueAt: null, doneAt: null, ownerId: "priya" });
    answering(found([REDLINE]));
    await show([{ ...ASKED, tasks: [task("Redline 5.1 for Bellhaven")] }]);
    await find();
    expect(items()[0]!.textContent).toContain("Task card: Redline 5.1 for Bellhaven");
    expect(button("Make task: Redline section 5.1")).toBeUndefined();
    // Two things in one message: only the one by that name is.
    answering(found([REDLINE, { ...REDLINE, text: "Send it to Sam", title: "Send it to Sam" }]));
    await show([{ ...ASKED, tasks: [task("send it to sam")] }]);
    await find();
    expect(items()[0]!.textContent).not.toContain("Task card");
    expect(items()[1]!.textContent).toContain("Task card: send it to sam");
    // Made from here under another title, it's that one.
    await act(async () => button("Make task: Redline section 5.1")!.click());
    await act(async () => asking.mock.calls[0]![0].onMade!("Redline the indemnity"));
    await show([{ ...ASKED, tasks: [task("send it to sam"), task("Redline the indemnity")] }]);
    expect(items()[0]!.textContent).toContain("Task card: Redline the indemnity");
  });

  it("offers nothing on a message that was deleted since", async () => {
    answering(found([REDLINE]));
    await show([{ ...ASKED, deletedAt: "2026-12-28T20:30:00Z" }]);
    await find();
    expect(items()[0]!.textContent).toContain("(deleted since)");
    expect(button("Make task: Redline section 5.1")).toBeUndefined();
  });

  it("offers no task on a matter they can only look at, and still says what there is to do", async () => {
    answering(found([REDLINE]));
    await draw(<Here />, [], { canPost: false, onlyView: "matter" });
    await find();
    expect(items()[0]!.textContent).toContain("Redline section 5.1");
    expect(button("Make task: Redline section 5.1")).toBeUndefined();
  });

  it("says when there's nothing to do, and when it couldn't look", async () => {
    answering(found([]));
    await show();
    await find();
    expect(card()!.textContent).toContain("Nobody has something left to do");
    // What was left out may be something to do.
    answering(found([], { dropped: 2 }));
    await find();
    expect(card()!.textContent).not.toContain("Nobody has something left to do");
    expect(card()!.textContent).toContain("2 items were left out");
    answering({ error: "Spector isn't available right now." }, 503);
    await find();
    expect(button("Try again")).toBeTruthy();
    answering({ status: "refused", leftOut: 0, read: { from: null, to: "2026-12-28T20:00:00Z" } });
    await find();
    expect(card()!.textContent).toContain("Spector couldn't look for action items here.");
  });

  it("gives way to what's asked in the same place next, and takes the place of what was", async () => {
    answering(found([REDLINE]));
    await show();
    await find();
    expect(api.asked).not.toBeNull();
    fetched.mockImplementation(async () => Response.json({ reading: { status: "empty" }, read: { from: null, to: "" }, share: false }));
    await act(async () => void (await spector.ask("What's left?")));
    expect(card()).toBeNull();
    expect(spector.asked).not.toBeNull();
    answering(found([REDLINE]));
    await find();
    expect(spector.asked).toBeNull();
    expect(card()).not.toBeNull();
  });
});

describe("the task it starts", () => {
  const field = (label: string) => document.getElementById([...document.querySelectorAll("label")].find((l) => l.textContent!.startsWith(label))!.htmlFor) as HTMLInputElement;
  const dialog = async (proposed: Asking["proposed"], where?: Partial<Place>, onMade = vi.fn()) => {
    await draw(<TaskDialog message={ASKED} onClose={vi.fn()} onCloseAutoFocus={vi.fn()} proposed={proposed} onMade={onMade} />, [ASKED], where);
    return onMade;
  };

  it("has the title, the owner and the day, for a person to change and save", async () => {
    const onMade = await dialog({ title: "Redline section 5.1", ownerId: "priya", day: "2026-12-31" });
    expect(field("Title").value).toBe("Redline section 5.1");
    expect(field("Due").value).toBe("2026-12-31");
    expect(actions.makeTask).not.toHaveBeenCalled();
    actions.makeTask.mockResolvedValue({ ok: true, data: ASKED });
    await act(async () => button("Create task")!.click());
    const [id, , task] = actions.makeTask.mock.calls[0]! as [string, string, { id: string }];
    expect([id, task]).toEqual(["m1", { id: task.id, title: "Redline section 5.1", ownerId: "priya", dueAt: "2026-12-31T14:00:00.000Z" }]);
    expect(onMade).toHaveBeenCalledWith(task.id);
  });

  it("starts from the message without one, has no day that has passed, and copies nothing out of a private channel", async () => {
    await dialog({ title: null, ownerId: null, day: "2026-12-24" });
    expect(field("Title").value).toBe("Priya, can you take 5.1?");
    expect(field("Due").value).toBe("");
    act(() => root.unmount());
    root = createRoot(document.body.appendChild(document.createElement("div")));
    await dialog({ title: "Redline section 5.1", ownerId: "priya", day: null }, { kind: "private" });
    expect(field("Title").value).toBe("");
  });
});
