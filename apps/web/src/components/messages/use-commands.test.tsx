// @vitest-environment jsdom
import type { Ask } from "@spector/core/messages";
import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { ChannelView } from "@/server/messages/channel";

/* What the composer's commands do, and what they say. */

const done = { ok: true, data: null };
const server = {
  setTopic: vi.fn(async () => done),
  addPeople: vi.fn(async (): Promise<unknown> => ({ ok: true, data: ["priya"] })),
  leaveChannel: vi.fn(async () => done),
  peopleIn: vi.fn(async () => ({ ok: true, data: { members: [], others: [] } })),
  setStatus: vi.fn(async () => done),
  setMuted: vi.fn(async (): Promise<unknown> => done),
  pauseNotifications: vi.fn(async () => done),
  remindOfNote: vi.fn(async (): Promise<unknown> => done),
};
vi.mock("@/server/messages/actions", () => server);
vi.mock("@/server/messages/channel-actions", () => server);
vi.mock("@/server/messages/people-actions", () => server);
vi.mock("@/server/messages/sidebar-actions", () => server);
vi.mock("@/server/messages/thread-actions", () => server);
const router = { push: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router, useParams: () => ({ channel: "c" }) }));
const shell = { notify: vi.fn(), openRecord: vi.fn() };
vi.mock("@/components/shell/shell-context", () => ({ useShell: () => shell }));
vi.mock("./use-messages", async (real) => ({ ...(await real<object>()), useMessages: () => ({ me: { id: "dana", name: "Dana Okafor" }, timeZone: "America/New_York" }) }));

const { AskProvider, useAsk } = await import("./ask");
const { useCommands } = await import("./use-commands");

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

let root: Root;
let run: (asked: Ask) => Promise<string | null>;
let asked: ReturnType<typeof useAsk>["asked"];
const back = vi.fn();

function Page({ channel }: { channel: ChannelView }) {
  const commands = useCommands(channel, back);
  const { asked: now } = useAsk();
  useEffect(() => {
    asked = now;
    run = commands.run;
  });
  return commands.dialogs;
}
const show = (more: Partial<ChannelView> = {}) =>
  act(async () =>
    root.render(
      <TooltipProvider>
        <AskProvider>
          <Page channel={{ id: "c", kind: "open", title: "#vendor-nda", topic: null, joined: true, memberCount: 3, mine: { muted: false, notify: null, sectionId: null }, ...more } as ChannelView} />
        </AskProvider>
      </TooltipProvider>,
    ),
  );
const does = async (ask: Ask) => {
  let error: string | null = null;
  await act(async () => void (error = await run(ask)));
  return error;
};
const dialog = () => document.querySelector('[role="dialog"]');

beforeEach(() => {
  // Tuesday, December 22, 2026, 4:10 PM in New York.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-22T21:10:00Z") });
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.clearAllMocks();
  vi.useRealTimers();
});

describe("a command", () => {
  it("does what it says, and tells only you", async () => {
    await show();
    expect(await does({ does: "remind", text: "call the clerk", at: "2026-12-23T14:00:00.000Z" })).toBeNull();
    expect(server.remindOfNote).toHaveBeenCalledWith("call the clerk", "2026-12-23T14:00:00.000Z");
    expect(shell.notify).toHaveBeenLastCalledWith("Reminder set for tomorrow at 9:00 AM. It’s in Later.");
    await does({ does: "mute" });
    expect(server.setMuted).toHaveBeenCalledWith("c", true);
    expect(shell.notify).toHaveBeenLastCalledWith("Muted #vendor-nda");
    await does({ does: "status", emoji: "🏛️", text: "In court", clearsAt: "2026-12-22T22:00:00.000Z" });
    expect(shell.notify).toHaveBeenLastCalledWith("Your status is 🏛️ In court, until today at 5:00 PM");
    await does({ does: "status", emoji: "", text: "Reading", clearsAt: null });
    expect(server.setStatus).toHaveBeenLastCalledWith({ emoji: "💬", text: "Reading", clearsAt: null });
    await does({ does: "status", emoji: "", text: "", clearsAt: null });
    expect(shell.notify).toHaveBeenLastCalledWith("Status cleared");
    await does({ does: "pause", until: "2026-12-22T22:00:00.000Z" });
    expect(shell.notify).toHaveBeenLastCalledWith("Notifications are paused until 5:00 PM");
    await does({ does: "pause", until: null });
    expect(shell.notify).toHaveBeenLastCalledWith("Notifications are on again");
  });

  it("leaves what the conversation says itself to the conversation", async () => {
    await show();
    await does({ does: "topic", topic: "Closes Friday" });
    expect(server.setTopic).toHaveBeenCalledWith("c", "Closes Friday");
    await does({ does: "invite", people: ["priya"] });
    expect(shell.notify).not.toHaveBeenCalled();
    expect(router.refresh).toHaveBeenCalledTimes(2);
    server.addPeople.mockResolvedValueOnce({ ok: true, data: [] });
    await does({ does: "invite", people: ["priya"] });
    expect(shell.notify).toHaveBeenLastCalledWith("They’re in #vendor-nda already.");
  });

  it("gives back why it wasn't done", async () => {
    await show();
    server.setMuted.mockRejectedValueOnce(new Error("offline"));
    expect(await does({ does: "mute" })).toBe("You're offline. Nothing changed.");
    server.remindOfNote.mockResolvedValueOnce({ ok: false, error: "Pick a time within a year." });
    expect(await does({ does: "remind", text: "x", at: "2028-01-01T00:00:00.000Z" })).toBe("Pick a time within a year.");
    expect(shell.notify).not.toHaveBeenCalled();
    await show({ mine: null });
    expect(await does({ does: "mute" })).toBe("You aren’t in #vendor-nda, so it doesn’t notify you.");
  });

  it("typed alone, opens what it changes", async () => {
    await show();
    await does({ does: "open", what: "topic" });
    expect(dialog()!.textContent).toContain("Edit topic");
    await show();
    await does({ does: "open", what: "invite" });
    expect(dialog()!.textContent).toContain("Add people to #vendor-nda");
    await does({ does: "open", what: "pause" });
    expect(asked).toEqual({ what: "pause" });
  });

  it("leaves a public channel at once, and asks before a private one", async () => {
    await show();
    await does({ does: "leave" });
    expect(server.leaveChannel).toHaveBeenCalledWith("c");
    await show({ kind: "private" });
    await does({ does: "leave" });
    expect(server.leaveChannel).toHaveBeenCalledTimes(1);
    expect(dialog()!.textContent).toContain("Leave #vendor-nda?");
    await show({ joined: false, mine: null });
    expect(await does({ does: "leave" })).toBe("You aren’t in #vendor-nda.");
    expect(server.leaveChannel).toHaveBeenCalledTimes(1);
  });
});
