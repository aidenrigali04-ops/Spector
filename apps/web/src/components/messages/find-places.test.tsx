// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { ListedChannel } from "@/server/messages/channels";
import type { SidebarRow } from "@/server/messages/sidebar";

/* What ⌘K finds in Messages. */

const server = { openDirect: vi.fn(), listChannels: vi.fn() };
vi.mock("@/server/messages/people-actions", () => server);
vi.mock("@/server/messages/channel-actions", () => server);
const router = { push: vi.fn(), refresh: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));
const shell = { notify: vi.fn() };
vi.mock("@/components/shell/shell-context", () => ({ useShell: () => shell }));
const live = { reload: vi.fn() };
vi.mock("./live", () => ({ useLive: () => live }));

const { useOfferPlaces } = await import("./find-places");
const { useFoundInMessages } = await import("./finder");

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

const row = (id: string, label: string, more: Partial<SidebarRow> = {}): SidebarRow => ({ id, label, kind: "open", isPrivate: false, unread: 0, mentions: 0, muted: false, notify: null, sectionId: null, lastMessageAt: null, peerId: null, alone: false, ...more });
const rows = [
  row("c1", "firm-general", { kind: "general", lastMessageAt: "2026-12-22T15:00:00Z" }),
  row("c2", "bellhaven", { kind: "client", unread: 2, lastMessageAt: "2026-12-20T15:00:00Z" }),
  row("d1", "Sam Reyes", { kind: "dm", peerId: "sam", lastMessageAt: "2026-12-21T15:00:00Z" }),
];
const people = [
  { id: "dana", label: "Dana Okafor", hint: null },
  { id: "priya", label: "Priya Natarajan", hint: null },
  { id: "sam", label: "Sam Reyes", hint: null },
];
const listed = (id: string, name: string, more: Partial<ListedChannel> = {}): ListedChannel => ({ id, name, kind: "open", about: null, record: null, members: 2, joined: false, archived: false, onlyView: false, ...more });

const Offer = () => (useOfferPlaces({ rows, people, me: "dana", open: "c1" }), null);
function Palette({ typed }: { typed: string }) {
  const found = useFoundInMessages(typed);
  return found ? (
    <ul>
      {found.map((f) => (
        <li key={f.id} onClick={f.run}>
          {f.label}
          {f.detail ? ` (${f.detail})` : ""}
        </li>
      ))}
    </ul>
  ) : (
    <p>Nothing of Messages</p>
  );
}

let root: Root;
const show = (typed: string, open = true) =>
  act(async () => {
    root.render(
      <>
        {open ? <Offer /> : null}
        <Palette typed={typed} />
      </>,
    );
  });
const later = () => act(() => new Promise<void>((r) => setTimeout(r, 200)));
const found = () => [...document.querySelectorAll("li")].map((li) => li.lastChild!.parentElement!.textContent);
const choose = (label: string) => act(async () => [...document.querySelectorAll("li")].find((li) => li.textContent!.startsWith(label))!.click());

beforeEach(() => {
  server.listChannels.mockResolvedValue({ ok: true, data: { channels: [], more: false } });
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.clearAllMocks();
});

describe("⌘K in Messages", () => {
  it("offers where you may want to go, before anything is typed, and nothing elsewhere", async () => {
    await show("");
    expect(found()).toEqual(["bellhaven (Unread)", "Sam Reyes"]);
    await choose("bellhaven");
    expect(router.push).toHaveBeenCalledWith("/messages/c2");
    expect(server.listChannels).not.toHaveBeenCalled();
    await show("", false);
    expect(document.body.textContent).toBe("Nothing of Messages");
  });

  it("finds colleagues you've no conversation with yet, and yourself for a note", async () => {
    await show("a");
    // Sam has one: it's there as that.
    await show("sam");
    expect(found()).toEqual(["Sam Reyes"]);
    await show("natar");
    expect(found()).toEqual(["Priya Natarajan (New message)"]);
    server.openDirect.mockResolvedValue({ ok: true, data: "d2" });
    await choose("Priya");
    expect(server.openDirect).toHaveBeenCalledWith(["priya"]);
    expect(router.push).toHaveBeenCalledWith("/messages/d2");
    expect(live.reload).toHaveBeenCalled();
    await show("dana");
    server.openDirect.mockRejectedValue(new Error("offline"));
    await choose("Dana Okafor (You)");
    expect(server.openDirect).toHaveBeenLastCalledWith([]);
    expect(shell.notify).toHaveBeenCalledWith("You're offline. The conversation wasn’t opened.", { tone: "danger" });
  });

  it("asks for the channels you aren't in, once typing pauses", async () => {
    server.listChannels.mockImplementation(async ({ show }: { show: string }) => ({ ok: true, data: { channels: show === "archived" ? [listed("c9", "bell-2019", { archived: true })] : [listed("c2", "bellhaven"), listed("c8", "bell-dispute")], more: false } }));
    await show("#be");
    await show("#bell");
    expect(found()).toEqual(["bellhaven (Unread)"]);
    await later();
    // Then the archived ones, as many as there's room for: a closed matter's channel is one.
    expect(server.listChannels.mock.calls).toEqual([
      [{ words: "bell", show: "all", after: null }, 10],
      [{ words: "bell", show: "archived", after: null }, 3],
    ]);
    expect(found()).toEqual(["bellhaven (Unread)", "bell-dispute (You aren’t in it)", "bell-2019 (Archived)"]);
    await choose("bell-dispute");
    expect(router.push).toHaveBeenCalledWith("/messages/c8");
  });
});
