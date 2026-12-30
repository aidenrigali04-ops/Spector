// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui";
import type { ChannelView } from "@/server/messages/channel";
import type { ListedChannel } from "@/server/messages/channels";
import type { MessagesApi } from "./use-messages";

/* Channels on screen: making one, the list of them, joining, and a conversation's details. */

const ok = <T,>(data: T) => async () => ({ ok: true, data }) as const;
const server = {
  createChannel: vi.fn(ok("c7") as () => Promise<unknown>),
  listChannels: vi.fn(ok({ channels: [], more: false }) as (...a: unknown[]) => Promise<unknown>),
  joinChannel: vi.fn(ok(null) as () => Promise<unknown>),
  peopleIn: vi.fn(ok({ members: [], others: [] }) as () => Promise<unknown>),
  addPeople: vi.fn(ok(["lee"]) as () => Promise<unknown>),
  removePerson: vi.fn(ok(null)),
  setManager: vi.fn(ok(null)),
  renameChannel: vi.fn(ok(null)),
  describeChannel: vi.fn(ok(null)),
  makePrivate: vi.fn(ok(null)),
  archiveChannel: vi.fn(ok(null)),
  leaveChannel: vi.fn(ok(null)),
  setTopic: vi.fn(ok(null)),
  setNotify: vi.fn(ok(null) as () => Promise<unknown>),
  setMuted: vi.fn(ok(null)),
  placeConversation: vi.fn(ok(null)),
  openDirect: vi.fn(ok("d9") as (people: string[]) => Promise<unknown>),
  saveDraft: vi.fn(async () => {}),
};
vi.mock("@/server/messages/channel-actions", () => server);
vi.mock("@/server/messages/sidebar-actions", () => server);
vi.mock("@/server/messages/people-actions", () => server);
vi.mock("@/server/messages/actions", () => server);
const router = { push: vi.fn(), refresh: vi.fn(), bfcacheId: "1" };
vi.mock("next/navigation", () => ({ useRouter: () => router, useParams: () => ({ channel: "c1" }), usePathname: () => "/messages/c1" }));
const shell = { notify: vi.fn(), openRecord: vi.fn() };
vi.mock("@/components/shell/shell-context", () => ({ useShell: () => shell }));
vi.mock("./live", () => ({ useLive: () => ({ presence: { priya: { state: "active" } }, here: "active", reload: vi.fn() }) }));
const openSearch = vi.fn();
vi.mock("./search-box", () => ({ useSearch: () => ({ open: openSearch }) }));
const ask = vi.fn();
vi.mock("./ask", () => ({ useAsk: () => ({ ask }) }));

const { ChannelDetails } = await import("./channel-details");
const { ChannelHeader } = await import("./channel-header");
const { ChannelsScreen } = await import("./channels-screen");
const { CreateChannel } = await import("./create-channel");
const { ChannelIntro } = await import("./channel-intro");
const { holdDraft } = await import("./drafts");
const { BackInFirm, Closed } = await import("./goes-on");
const { JoinBar } = await import("./join-bar");
const { MessagesContext } = await import("./use-messages");

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollIntoView ??= () => {};
  Element.prototype.hasPointerCapture ??= () => false;
  window.matchMedia ??= (() => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
});

const people = [
  { id: "dana", label: "Dana Okafor", hint: "Owner" },
  { id: "lee", label: "Lee Park", hint: "Associate" },
  { id: "priya", label: "Priya Natarajan", hint: "Paralegal" },
];
const listed = (id: string, name: string, more: Partial<ListedChannel> = {}): ListedChannel => ({ id, name, kind: "open", about: null, record: null, members: 2, joined: false, archived: false, onlyView: false, ...more });
const channel = (more: Partial<ChannelView> = {}): ChannelView => ({
  ...{ id: "c1", kind: "open", name: "vendor-ndas", title: "#vendor-ndas", topic: "Redlines due Friday", description: null, record: null },
  ...{ createdAt: "2026-12-21T15:00:00Z", createdBy: "Dana Okafor", archivedAt: null, memberCount: 2, canPost: true, onlyView: null, joined: true, manages: true },
  ...{ members: [{ id: "dana", name: "Dana Okafor" }, { id: "priya", name: "Priya Natarajan" }] as ChannelView["members"], mine: { notify: null, muted: false, sectionId: null } },
  ...{ lastReadMessageId: null, mergedLine: null, hold: null, limit: null, privateLimit: null, next: null, before: null, back: null },
  ...more,
});

let root: Root;
const inMessages = (view: React.ReactNode) => (
  <TooltipProvider>
    <MessagesContext.Provider value={{ me: { id: "dana", name: "Dana Okafor" }, timeZone: "America/New_York", now: new Date("2026-12-25T15:00:00Z"), names: new Map() } as unknown as MessagesApi}>{view}</MessagesContext.Provider>
  </TooltipProvider>
);
const show = (view: React.ReactNode) => act(async () => root.render(inMessages(view)));
const all = <E extends HTMLElement>(selector: string, within: ParentNode = document) => [...within.querySelectorAll<E>(selector)];
const text = (el: Element) => (el.getAttribute("aria-label") ?? el.textContent ?? "").trim();
const button = (name: string, within: ParentNode = document) => all<HTMLButtonElement>("button", within).find((b) => text(b) === name)!;
const field = (name: string) => all<HTMLInputElement>("input, textarea").find((i) => text(i) === name || i.labels?.[0]?.textContent?.replace(" Optional", "") === name)!;
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
const radio = (name: string) => all('[role="radio"]').find((r) => (r.closest("label") ?? r.parentElement!).textContent!.startsWith(name))!;
const click = (el: Element) => act(async () => (el as HTMLElement).click());
const press = (el: Element, key: string) => act(async () => void el.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })));
const type = (el: HTMLInputElement, value: string) =>
  act(async () => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
const openMenu = (el: HTMLElement) => act(async () => (el.focus(), void el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }))));
const item = (name: string) => all('[role^="menuitem"]').find((i) => text(i) === name)!;
/** The list asks once typing has stopped for a moment. */
const paused = () => act(() => new Promise<void>((r) => setTimeout(r, 220)));

let bfcache = 0;
beforeEach(() => {
  // Each test is a visit of its own.
  router.bfcacheId = String(++bfcache);
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  vi.clearAllMocks();
});

describe("making a channel", () => {
  it("says what it will be called, takes people by name, and opens it", async () => {
    const onClose = vi.fn();
    await show(<CreateChannel people={people} me="dana" onClose={onClose} />);
    expect(button("Create channel").disabled).toBe(true);
    await type(field("Name"), "Vendor NDAs");
    expect(dialog().textContent).toContain("It will be #vendor-ndas.");
    await click(radio("Private"));
    // You're in it anyway, so you aren't offered.
    await type(field("Add people"), "a");
    expect(all('[role="option"]').map((o) => o.textContent)).toEqual([expect.stringContaining("Lee Park"), expect.stringContaining("Priya Natarajan")]);
    await type(field("Add people"), "pri");
    await press(field("Add people"), "Enter");
    expect(button("Remove Priya Natarajan")).toBeDefined();
    await click(button("Create channel"));
    expect(server.createChannel).toHaveBeenCalledWith({ name: "Vendor NDAs", description: "", isPrivate: true, people: ["priya"] });
    expect(onClose).toHaveBeenCalled();
    expect(router.push).toHaveBeenCalledWith("/messages/c7");
    expect(router.refresh).toHaveBeenCalled();
  });

  it("keeps what's typed when the name is taken, and says so in the field", async () => {
    server.createChannel.mockResolvedValueOnce({ ok: false, error: "There’s a channel called #random already." });
    const onClose = vi.fn();
    await show(<CreateChannel people={people} me="dana" name="random" onClose={onClose} />);
    await press(field("Name"), "Enter");
    expect(field("Name").getAttribute("aria-invalid")).toBe("true");
    expect(dialog().textContent).toContain("There’s a channel called #random already.");
    expect(onClose).not.toHaveBeenCalled();
    await type(field("Name"), "random-2");
    expect(dialog().textContent).not.toContain("There’s a channel called");
  });
});

describe("the list of channels", () => {
  const initial = { channels: [listed("c1", "vendor-ndas", { joined: true }), listed("c2", "random")], more: true };

  it("joins one from the list", async () => {
    await show(<ChannelsScreen initial={initial} />);
    expect(all("ul[aria-label=Channels] a").map((a) => a.textContent)).toEqual(["vendor-ndasJoined · 2 members", "random2 members"]);
    await click(button("Join #random"));
    expect(server.joinChannel).toHaveBeenCalledWith("c2");
    expect(all("ul[aria-label=Channels] a")[1]!.textContent).toBe("randomJoined · 3 members");
    expect(shell.notify).toHaveBeenCalledWith("You joined #random");
    // The page has read nothing itself: it came with the list.
    expect(server.listChannels).not.toHaveBeenCalled();
  });

  it("doesn't offer to join one whose matter is theirs to look at only, and still leads to it", async () => {
    await show(<ChannelsScreen initial={{ channels: [listed("c1", "bell-dispute", { kind: "matter", record: "Bell dispute", members: null, onlyView: true }), listed("c2", "random")], more: false }} />);
    expect(button("Join #bell-dispute")).toBeUndefined();
    expect(button("Join #random")).toBeTruthy();
    expect(all("ul[aria-label=Channels] a")[0]!.getAttribute("href")).toBe("/messages/c1");
  });

  it("goes on from the last one shown", async () => {
    server.listChannels.mockResolvedValueOnce({ ok: true, data: { channels: [listed("c3", "zoning")], more: false } });
    await show(<ChannelsScreen initial={initial} />);
    await click(button("Show more"));
    expect(server.listChannels).toHaveBeenCalledWith({ words: "", show: "all", after: { name: "random", id: "c2" } }, undefined);
    expect(all("ul[aria-label=Channels] a")).toHaveLength(3);
    expect(button("Show more")).toBeUndefined();
  });

  it("searches once typing stops, keeps to the last thing asked, and offers to make what isn't there", async () => {
    let first: (r: unknown) => void = () => undefined;
    server.listChannels.mockImplementationOnce(() => new Promise((r) => (first = r)));
    await show(<ChannelsScreen initial={initial} />);
    const search = field("Search channels");
    await type(search, "de");
    await type(search, "dep");
    await paused();
    expect(server.listChannels).toHaveBeenCalledTimes(1);
    await type(search, "Depositions 2027");
    await paused();
    // The first answer comes last.
    await act(async () => first({ ok: true, data: { channels: [listed("c4", "deposits")], more: false } }));
    expect(document.body.textContent).toContain("No channel matches “Depositions 2027”.");
    expect(all("ul[aria-label=Channels] a")).toHaveLength(0);
    await click(button("Create #depositions-2027"));
    expect(ask).toHaveBeenCalledWith({ what: "channel", name: "Depositions 2027" }, search);
    // A closed matter's channel is archived, and most of what's looked for and isn't here is one.
    server.listChannels.mockResolvedValueOnce({ ok: true, data: { channels: [listed("c5", "depositions-2027", { archived: true })], more: false } });
    await click(button("Look in archived channels"));
    expect(document.activeElement).toBe(search);
    await paused();
    expect(server.listChannels).toHaveBeenLastCalledWith({ words: "Depositions 2027", show: "archived", after: null }, undefined);
    expect(all("ul[aria-label=Channels] a")).toHaveLength(1);
    expect(button("Look in archived channels")).toBeUndefined();
  });

  it("searches for what was typed before the page was ready", async () => {
    const page = inMessages(<ChannelsScreen initial={{ channels: [listed("c1", "vendor-ndas"), listed("c2", "leases")], more: false }} />);
    const host = document.body.appendChild(document.createElement("div"));
    host.innerHTML = renderToString(page);
    field("Search channels").value = "lease";
    server.listChannels.mockImplementation(ok({ channels: [listed("c2", "leases")], more: false }));
    act(() => root.unmount());
    await act(async () => void (root = hydrateRoot(host, page)));
    await paused();
    expect(server.listChannels).toHaveBeenCalledExactlyOnceWith({ words: "lease", show: "all", after: null }, undefined);
    expect(field("Search channels").value).toBe("lease");
    expect(all("ul[aria-label=Channels] a").map((a) => a.getAttribute("href"))).toEqual(["/messages/c2"]);
  });

  it("says what went wrong, and asks again", async () => {
    server.listChannels.mockRejectedValueOnce(new Error("offline"));
    await show(<ChannelsScreen initial={initial} />);
    await type(field("Search channels"), "ven");
    await paused();
    expect(document.querySelector('[role="alert"]')!.textContent).toContain("You're offline. The channels weren't loaded.");
    server.listChannels.mockResolvedValueOnce({ ok: true, data: { channels: [listed("c1", "vendor-ndas")], more: false } });
    await click(button("Try again"));
    expect(document.querySelector('[role="alert"]')).toBeNull();
    expect(all("ul[aria-label=Channels] a")).toHaveLength(1);
  });
});

describe("a channel's details", () => {
  function Details({ of, at = "about", onClose = () => {} }: { of: ChannelView; at?: "about" | "members" | "settings"; onClose?: () => void }) {
    const [tab, setTab] = useState(at);
    return <ChannelDetails channel={of} tab={tab} onTab={setTab} usual="mentions" sections={[{ id: "s1", name: "Trial prep" }]} onClose={onClose} />;
  }

  it("tells what it's about; whoever manages it changes its name, and anyone in it the topic", async () => {
    await show(<Details of={channel()} />);
    expect(all("dl > div").map((d) => d.textContent)).toEqual([
      "NameEdit name#vendor-ndas",
      "TopicEdit topicRedlines due Friday",
      "What it’s forAdd what it’s for",
      "Who can read itEveryone in the firm",
      "CreatedMonday, December 21st, by Dana Okafor",
    ]);
    await click(button("Edit name"));
    await type(field("Name"), "Vendor agreements");
    await press(field("Name"), "Enter");
    expect(server.renameChannel).toHaveBeenCalledWith("c1", "Vendor agreements");
    expect(router.refresh).toHaveBeenCalled();

    await show(<Details of={channel({ manages: false })} />);
    expect(all("dl button").map(text)).toEqual(["Edit topic"]);
  });

  it("a matter's says who may read it, and keeps the matter's name", async () => {
    await show(<Details of={channel({ kind: "matter", record: { kind: "matter", id: "m1", label: "Bellhaven contract dispute" } })} />);
    expect(all("dl > div")[0]!.textContent).toBe("Name#vendor-ndas");
    expect(document.body.textContent).toContain("Everyone who can open the matter");
    await click(button("Bellhaven contract dispute"));
    expect(shell.openRecord).toHaveBeenCalledWith({ kind: "matter", id: "m1", label: "Bellhaven contract dispute" });
  });

  it("lists who's in it; a manager makes others managers, removes people and adds them", async () => {
    server.peopleIn.mockResolvedValue({ ok: true, data: { members: [{ ...people[0]!, manager: true }, { ...people[2]!, manager: false }], others: [people[1]!] } });
    await show(<Details of={channel()} at="members" />);
    const [dana, priya] = all('ul[aria-label="People in #vendor-ndas"] > li').map((li) => li.textContent);
    expect(dana).toMatch(/Dana Okafor.*Manager$/);
    expect(priya).toMatch(/Priya Natarajan.*Paralegal$/);
    // Nobody takes themselves out here: that's leaving.
    expect(button("More for Dana Okafor")).toBeUndefined();
    await openMenu(button("More for Priya Natarajan"));
    await click(item("Make a manager"));
    expect(server.setManager).toHaveBeenCalledWith("c1", "priya", true);
    expect(shell.notify).toHaveBeenCalledWith("Priya Natarajan manages #vendor-ndas too");

    await openMenu(button("More for Priya Natarajan"));
    await click(item("Remove from the channel"));
    expect(dialog().textContent).toContain("They won’t have #vendor-ndas in their sidebar anymore.");
    await click(button("Remove", dialog()));
    expect(server.removePerson).toHaveBeenCalledWith("c1", "priya");

    await click(button("Add people"));
    expect(all('[role="option"]')).toHaveLength(1);
    await type(field("People to add"), "lee");
    await press(field("People to add"), "Enter");
    await press(field("People to add"), "Enter");
    expect(server.addPeople).toHaveBeenCalledWith("c1", ["lee"]);
    expect(dialog()).toBeNull();
  });

  it("says why nobody was added, and keeps who was chosen", async () => {
    server.peopleIn.mockResolvedValue({ ok: true, data: { members: [{ ...people[0]!, manager: true }], others: [people[1]!] } });
    server.addPeople.mockResolvedValueOnce({ ok: false, error: "Lee Park can’t open this matter." });
    await show(<Details of={channel({ kind: "private" })} at="members" />);
    await click(button("Add people"));
    expect(dialog().textContent).toContain("They’ll be able to read everything in it, from the start.");
    await type(field("People to add"), "lee");
    await press(field("People to add"), "Enter");
    await click(button("Add", dialog()));
    expect(dialog().querySelector('[role="alert"]')!.textContent).toBe("Lee Park can’t open this matter.");
    expect(button("Remove Lee Park")).toBeDefined();
  });

  it("sets when it notifies you, and goes back when that's refused", async () => {
    await show(<Details of={channel()} at="settings" />);
    expect(radio("Default").getAttribute("aria-checked")).toBe("true");
    expect(document.body.textContent).toContain("Mentions, as in your preferences");
    await click(radio("All messages"));
    expect(server.setNotify).toHaveBeenCalledWith("c1", "all");
    expect(radio("All messages").getAttribute("aria-checked")).toBe("true");
    server.setNotify.mockResolvedValueOnce({ ok: false, error: "That conversation isn't open to you." });
    await click(radio("Nothing"));
    expect(radio("Nothing").getAttribute("aria-checked")).toBe("false");
    expect(shell.notify).toHaveBeenCalledWith("That conversation isn't open to you.", { tone: "danger" });
    await click(document.querySelector('[role="switch"]')!);
    expect(server.setMuted).toHaveBeenCalledWith("c1", true);
  });

  it("asks before it's archived or made private, and opens again at once", async () => {
    await show(<Details of={channel()} at="settings" />);
    await click(button("Archive channel"));
    expect(server.archiveChannel).not.toHaveBeenCalled();
    await click(button("Archive channel", dialog()));
    expect(server.archiveChannel).toHaveBeenCalledWith("c1", true);
    await click(button("Make private"));
    expect(dialog().textContent).toContain("It can’t be made public again.");
    await click(button("Make private", dialog()));
    expect(server.makePrivate).toHaveBeenCalledWith("c1");
    await show(<Details of={channel({ archivedAt: "2026-12-25T10:00:00Z", canPost: false, mine: null })} at="settings" />);
    await click(button("Unarchive channel"));
    expect(server.archiveChannel).toHaveBeenLastCalledWith("c1", false);
  });

  it("says when private channels aren't kept as long as this one", async () => {
    const asks = async (more: Partial<ChannelView>) => {
      await show(<Details of={channel(more)} at="settings" />);
      await click(button("Make private"));
      const said = dialog().textContent!;
      await click(button("Cancel", dialog()));
      return said;
    };
    expect(await asks({ privateLimit: 90 })).toContain("Messages in private channels are deleted after 90 days, and that starts here a day from now.");
    expect(await asks({ privateLimit: 90, limit: { days: 365, startsAt: "2026-12-01T00:00:00Z" } })).toContain("after 90 days");
    expect(await asks({ privateLimit: 365, limit: { days: 90, startsAt: "2026-12-01T00:00:00Z" } })).not.toContain("deleted");
    expect(await asks({})).not.toContain("deleted");
  });

  it("offers to join what you aren't in", async () => {
    await show(<Details of={channel({ joined: false, manages: false, mine: null })} at="settings" />);
    await click(button("Join channel"));
    expect(server.joinChannel).toHaveBeenCalledWith("c1");
    expect(shell.notify.mock.lastCall![0]).toBe("You joined #vendor-ndas");
  });

  it("of a matter you can only look at, there's nothing to change, and it says why you can't join", async () => {
    const viewed = channel({ kind: "matter", record: { kind: "matter", id: "m1", label: "Bell dispute" }, canPost: false, onlyView: "matter", manages: false });
    await show(<Details key="about" of={viewed} />);
    expect(all("dl button").map((b) => b.textContent)).toEqual(["Bell dispute"]);
    // In it from when they worked on it: leaving is theirs.
    expect(button("Leave channel")).toBeTruthy();
    await show(<Details key="members" of={viewed} at="members" />);
    expect(button("Add people")).toBeUndefined();
    await show(<Details key="settings" of={{ ...viewed, joined: false, mine: null }} at="settings" />);
    expect(document.body.textContent).toContain("You can view this matter, so you can read its channel but not join it.");
    expect(button("Join channel")).toBeUndefined();
  });

  it("closes with Esc, and gives a direct message its people and its settings", async () => {
    const onClose = vi.fn();
    await show(<Details of={channel({ kind: "dm", title: "Priya Natarajan", name: null, topic: null })} onClose={onClose} />);
    expect(all('[role="tab"]').map((t) => t.textContent)).toEqual([expect.stringContaining("People"), "Settings"]);
    expect(document.activeElement?.getAttribute("role")).toBe("tab");
    await press(document.activeElement!, "Escape");
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("over and under the conversation", () => {
  it("the header opens the details: the name what it's about, the faces who's in it", async () => {
    const onDetails = vi.fn();
    await show(<ChannelHeader channel={channel()} onDetails={onDetails} />);
    await click(button("vendor-ndas"));
    await click(button("2 members"));
    expect(onDetails.mock.calls).toEqual([["about"], ["members"]]);
    await click(button("Search in this conversation"));
    expect(openSearch).toHaveBeenCalledWith("in:#vendor-ndas ");
    await show(<ChannelHeader channel={channel({ kind: "dm", title: "Priya Natarajan", topic: null })} onDetails={onDetails} />);
    await click(button("Priya Natarajan"));
    expect(onDetails).toHaveBeenLastCalledWith("members");
  });

  it("a channel you only read has a bar to join it", async () => {
    const onJoined = vi.fn();
    server.joinChannel.mockResolvedValueOnce({ ok: false, error: "It was archived." });
    await show(<JoinBar channel={channel()} onJoined={onJoined} />);
    await click(button("Join channel"));
    expect(shell.notify).toHaveBeenCalledWith("It was archived.", { tone: "danger" });
    expect(onJoined).not.toHaveBeenCalled();
    await click(button("Join channel"));
    expect(onJoined).toHaveBeenCalled();
    expect(router.refresh).toHaveBeenCalled();
  });
});

describe("somebody in the firm again", () => {
  const group = (more: Partial<ChannelView> = {}) => channel({ id: "g1", kind: "group_dm", name: null, title: "Lee Park, Priya Natarajan", memberCount: 3, ...more });
  const bar = () => root && document.body.textContent!;

  it("a group starts afresh from a button, with what's typed there kept first", async () => {
    const onDone = vi.fn();
    await show(<BackInFirm channel={group()} onDone={onDone} />);
    expect(bar()).toBe("");
    await show(<BackInFirm channel={group({ back: { names: ["Lee Park"], away: 0, people: ["lee", "priya"] } })} onDone={onDone} />);
    expect(bar()).toContain("Lee Park is back in the firm, but not in this group. Start a new one with everybody?");
    server.openDirect.mockResolvedValueOnce({ ok: false, error: "Everyone in a direct message has to be in your firm." });
    await click(button("Start a new group"));
    expect(shell.notify).toHaveBeenCalledWith("Everyone in a direct message has to be in your firm.", { tone: "danger" });
    expect(router.push).not.toHaveBeenCalled();
    expect(server.saveDraft).not.toHaveBeenCalled();

    holdDraft("g1", { text: "Shall we meet", mentions: [] });
    await click(button("Start a new group"));
    expect(server.saveDraft).toHaveBeenCalledWith("g1", { text: "Shall we meet", mentions: [] });
    expect(server.openDirect).toHaveBeenLastCalledWith(["lee", "priya"]);
    expect(server.saveDraft.mock.invocationCallOrder[0]!).toBeLessThan(server.openDirect.mock.invocationCallOrder.at(-1)!);
    expect(router.push).toHaveBeenCalledWith("/messages/d9");
    expect(onDone).not.toHaveBeenCalled();
  });

  it("a group that somebody else is still missing from says why it can't yet", async () => {
    await show(<BackInFirm channel={group({ back: { names: ["Lee Park", "Priya Natarajan"], away: 1, people: ["lee", "priya", "noor"] } })} onDone={vi.fn()} />);
    expect(bar()).toContain("Lee Park and Priya Natarajan are back in the firm, but not in this group. One other person it was for isn’t in the firm now. You can start a new group once they’re back, or start one without them.");
    expect(all("button")).toHaveLength(0);
  });

  it("a conversation of two takes them back, and says what they'll see", async () => {
    const onDone = vi.fn();
    server.openDirect.mockResolvedValueOnce({ ok: true, data: "d1" });
    await show(<BackInFirm channel={channel({ id: "d1", kind: "dm", name: null, title: "Lee Park", back: { names: ["Lee Park"], away: 0, people: ["lee"] } })} onDone={onDone} />);
    expect(bar()).toContain("Lee Park is back in the firm. Add them back to this conversation? They’ll see everything in it.");
    await click(button("Add them back"));
    expect(router.push).not.toHaveBeenCalled();
    expect(router.refresh).toHaveBeenCalled();
    expect(onDone).toHaveBeenCalled();
  });

  it("the old group leads to the new one, and the new one to what was said before", async () => {
    await show(<Closed channel={group({ archivedAt: "2026-12-25T15:00:00Z", next: "g2" })} what="post" />);
    expect(bar()).toBe("This conversation goes on in a new group. What was said here stays. Open the new group");
    expect(all<HTMLAnchorElement>("a")[0]!.getAttribute("href")).toBe("/messages/g2");
    await show(<Closed channel={channel({ archivedAt: "2026-12-25T15:00:00Z" })} what="reply" />);
    expect(bar()).toBe("This channel is archived, and no one can reply in it.");

    const intro = (before: string | null) => show(<ChannelIntro channel={group({ id: "g2", before })} timeZone="America/New_York" now={new Date("2026-12-25T15:00:00Z")} />);
    await intro("g1");
    expect(bar()).toContain("This goes on from an earlier group with Lee Park, Priya Natarajan.");
    expect(all<HTMLAnchorElement>("a").map((a) => [a.textContent, a.getAttribute("href")])).toEqual([["Earlier messages", "/messages/g1"]]);
    await intro(null);
    expect(bar()).toContain("This is the start of your conversation with Lee Park, Priya Natarajan.");
    expect(all("a")).toHaveLength(0);
  });
});
