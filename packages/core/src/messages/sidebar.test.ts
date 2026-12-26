import { describe, expect, it } from "vitest";
import { arrangeSidebar, conversationsFor, isUnread, reorder, waitingIn, type SidebarConversation, type SidebarOptions } from "./sidebar";

const row = (label: string, extra: Partial<SidebarConversation> = {}): SidebarConversation => ({
  id: label,
  kind: "open",
  label,
  unread: 0,
  mentions: 0,
  muted: false,
  sectionId: null,
  lastMessageAt: null,
  ...extra,
});
const dm = (label: string, extra: Partial<SidebarConversation> = {}) => row(label, { kind: "dm", ...extra });
const at = (hour: number) => `2026-12-20T${String(hour).padStart(2, "0")}:00:00.000Z`;

const rows = [
  dm("Priya", { lastMessageAt: at(9) }),
  dm("Sam", { lastMessageAt: at(12) }),
  row("vendors", { lastMessageAt: at(8), unread: 2 }),
  row("matter-10", { kind: "matter" }),
  row("matter-9", { kind: "matter", lastMessageAt: at(10) }),
  row("firm-general", { kind: "general", lastMessageAt: at(11) }),
];
const plain: SidebarOptions = { sections: [], sort: "name", unreadsOnly: false, shut: [], open: null };
const drawn = (from: readonly SidebarConversation[], options: Partial<SidebarOptions> = {}) => arrangeSidebar(from, { ...plain, ...options }).map((p) => `${p.name}: ${p.shown.map((r) => r.label).join(", ")}`);

describe("arrangeSidebar", () => {
  it("has channels by name, and direct messages with the latest first", () => {
    expect(drawn(rows)).toEqual(["Channels: firm-general, matter-9, matter-10, vendors", "Direct messages: Sam, Priya"]);
  });

  it("puts your sections first, in your order, with both kinds in them", () => {
    const mine = [dm("Priya", { sectionId: "b", lastMessageAt: at(9) }), row("vendors", { sectionId: "b" }), row("billing", { sectionId: "a" }), row("firm-general", { kind: "general" })];
    const sections = [
      { id: "b", name: "Trial team" },
      { id: "a", name: "Admin" },
    ];
    expect(drawn(mine, { sections })).toEqual(["Trial team: Priya, vendors", "Admin: billing", "Channels: firm-general", "Direct messages: "]);
  });

  it("keeps a conversation whose section is gone where it began", () => {
    expect(drawn([row("vendors", { sectionId: "gone" })])).toEqual(["Channels: vendors", "Direct messages: "]);
  });

  it("goes by latest message when that's the choice, the quiet ones last by name", () => {
    expect(drawn(rows, { sort: "recent" })[0]).toBe("Channels: firm-general, matter-9, vendors, matter-10");
  });

  it("still shows what's unread, and what's open, in a closed section", () => {
    expect(drawn(rows, { shut: ["channels"], open: "matter-9" })[0]).toBe("Channels: matter-9, vendors");
    expect(arrangeSidebar(rows, { ...plain, shut: ["channels"] })[0]).toMatchObject({ key: "channels", shut: true, own: false });
  });

  it("with Unreads only, has no section without one, and keeps the open conversation", () => {
    expect(drawn(rows, { unreadsOnly: true })).toEqual(["Channels: vendors"]);
    expect(drawn(rows, { unreadsOnly: true, open: "Priya" })).toEqual(["Channels: vendors", "Direct messages: Priya"]);
  });
});

describe("what's unread", () => {
  it("is nothing in a muted conversation, unless it mentions you", () => {
    expect(isUnread(row("a", { unread: 3 }))).toBe(true);
    expect(isUnread(row("a", { unread: 3, muted: true }))).toBe(false);
    expect(isUnread(row("a", { unread: 3, mentions: 1, muted: true }))).toBe(true);
  });

  it("waits for you when it's a direct message or a mention", () => {
    expect(waitingIn(row("a", { unread: 3 }))).toBe(0);
    expect(waitingIn(row("a", { unread: 3, mentions: 2 }))).toBe(2);
    expect(waitingIn(dm("a", { unread: 3, mentions: 1 }))).toBe(3);
    expect(waitingIn(dm("a", { unread: 3, mentions: 1, muted: true }))).toBe(1);
  });
});

describe("reorder", () => {
  it("moves one before another, or to the end", () => {
    expect(reorder(["a", "b", "c"], "c", "a")).toEqual(["c", "a", "b"]);
    expect(reorder(["a", "b", "c"], "a", null)).toEqual(["b", "c", "a"]);
    expect(reorder(["a", "b", "c"], "b", "b")).toEqual(["a", "b", "c"]);
  });
});

describe("conversationsFor", () => {
  const found = (typed: string, open: string | null = null, most = 8) => conversationsFor(rows, typed, open, most).map((r) => r.label);

  it("offers what's unread, then the latest, but not the one on screen", () => {
    expect(found("", "Sam")).toEqual(["vendors", "firm-general", "matter-9", "Priya", "matter-10"]);
    expect(found("", null, 2)).toEqual(["vendors", "Sam"]);
  });

  it("finds one by any word of its name, first those that begin with what's typed", () => {
    const more = [dm("Ana Samson", { lastMessageAt: at(12) }), dm("Sam Reyes", { lastMessageAt: at(9) }), dm("Priya, Sam", { unread: 1 })];
    expect(conversationsFor(more, "sam", null, 8).map((r) => r.label)).toEqual(["Sam Reyes", "Priya, Sam", "Ana Samson"]);
    expect(found("#MATTER 9", "matter-9")).toEqual(["matter-9"]);
    expect(found("general")).toEqual(["firm-general"]);
    expect(found("nobody")).toEqual([]);
    expect(found("#")).toEqual([]);
  });
});
