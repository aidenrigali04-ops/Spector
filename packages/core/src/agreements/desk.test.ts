import { describe, expect, it } from "vitest";
import { deskState, deskTitle, expiresSoon, turnText, type DeskAgreement } from "./desk";

const NOW = new Date("2026-12-14T15:00:00Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3600_000).toISOString();
const DANA = { id: "u-dana" };
const party = (name: string, over: Partial<DeskAgreement["recipients"][number]> = {}): DeskAgreement["recipients"][number] => ({
  name,
  email: `${name.split(" ")[0]!.toLowerCase()}@example.com`,
  role: "signer",
  status: "pending",
  signing_order: 1,
  ...over,
});
const agreement = (over: Partial<DeskAgreement> = {}): DeskAgreement => ({
  title: "Engagement letter · Lease renewal",
  status: "draft",
  client_name: "Bellhaven Marine Supply Inc.",
  matter_title: "Lease renewal",
  owner_id: "u-dana",
  owner_name: "Dana Okafor",
  expires_at: null,
  completed_at: null,
  recipients: [party("Marcus Hale")],
  last_event_kind: "edited",
  last_event_at: hoursAgo(3),
  last_activity_at: hoursAgo(3),
  my_turn: false,
  approval_hold: null,
  ...over,
});
const state = (over: Partial<DeskAgreement>) => deskState(agreement(over), DANA, NOW);

describe("a card's name for an agreement", () => {
  it("leaves out the matter or client it ends with, and nothing else", () => {
    expect(deskTitle(agreement())).toBe("Engagement letter");
    expect(deskTitle(agreement({ title: "Conflict waiver · Bellhaven Marine Supply Inc.", matter_title: null }))).toBe("Conflict waiver");
    expect(deskTitle(agreement({ title: "Lease renewal" }))).toBe("Lease renewal");
    expect(deskTitle(agreement({ title: "Lease amendment · Pier 4" }))).toBe("Lease amendment · Pier 4");
  });
});

describe("where a card says it stands", () => {
  it("is a draft's last change, and whose draft when it isn't the reader's", () => {
    expect(state({})).toEqual({ text: "Draft · 3h ago", tone: "neutral" });
    expect(state({ owner_id: "u-sam", owner_name: "Sam Reyes", last_activity_at: hoursAgo(25) })).toEqual({ text: "Draft · Sam, yesterday", tone: "neutral" });
  });

  it("is what holds a draft back, over anything else", () => {
    expect(state({ approval_hold: "mine" }).text).toBe("Waiting on your approval");
    expect(state({ approval_hold: "pending" }).text).toBe("Waiting for approval");
    expect(state({ approval_hold: "changes" })).toEqual({ text: "Changes asked for", tone: "warn" });
  });

  it("is how far it's gone once it's out, and its last day once that's near", () => {
    expect(state({ status: "sent", recipients: [party("Marcus Hale", { status: "sent" })] }).text).toBe("Sent · not opened");
    // Sam signs first: the client hasn't been sent anything to open.
    expect(state({ status: "sent", recipients: [party("Sam Reyes", { status: "sent" }), party("Marcus Hale", { signing_order: 2 })] }).text).toBe("Waiting on Sam");
    expect(state({ status: "sent", recipients: [party("Sam Reyes", { status: "sent" }), party("Marcus Hale", { status: "sent" })] }).text).toBe("Sent · not opened");
    expect(state({ status: "viewed", last_event_kind: "viewed", last_event_at: hoursAgo(2) }).text).toBe("Viewed 2h ago");
    // Something happened since it was viewed: when it was viewed isn't the last step's time.
    expect(state({ status: "viewed", last_event_kind: "reminded" }).text).toBe("Viewed");
    expect(state({ status: "viewed", recipients: [party("Marcus Hale", { status: "signed" }), party("Dana Okafor"), party("Priya Shah", { role: "cc" })] }).text).toBe("1 of 2 signed");
    expect(state({ status: "sent", my_turn: true }).text).toBe("Your turn");
    expect(state({ status: "sent", my_turn: true, expires_at: hoursAgo(-49) })).toEqual({ text: "Expires in 2 days", tone: "warn" });
    expect(state({ status: "sent", expires_at: hoursAgo(1) }).text).toBe("Expires now");
  });

  it("is how it ended, and when", () => {
    expect(state({ status: "completed", completed_at: hoursAgo(26) })).toEqual({ text: "Signed yesterday", tone: "ok" });
    expect(state({ status: "declined", last_event_kind: "declined", last_event_at: hoursAgo(5) }).text).toBe("Declined 5h ago");
    expect(state({ status: "expired", expires_at: "2026-11-02T15:00:00Z" }).text).toBe("Expired Nov 2");
    expect(state({ status: "voided" })).toEqual({ text: "Voided", tone: "muted" });
  });

  it("counts an agreement as near its last day only while it's out", () => {
    const soon = hoursAgo(-20);
    expect(expiresSoon({ status: "sent", expires_at: soon }, NOW)).toBe(true);
    expect(expiresSoon({ status: "draft", expires_at: soon }, NOW)).toBe(false);
    expect(expiresSoon({ status: "sent", expires_at: hoursAgo(-24 * 5) }, NOW)).toBe(false);
  });
});

describe("why it waits on the reader", () => {
  const me = (over = {}) => party("Dana Okafor", { status: "sent", ...over });
  const said = (...recipients: DeskAgreement["recipients"]) => turnText({ recipients }, "Dana@Example.com");
  it("says who it goes to next, or that they're the last", () => {
    expect(said(me(), party("Marcus Hale", { signing_order: 2 }), party("Elena Ruiz", { signing_order: 3 }))).toBe("Sign it, then it goes to Marcus Hale");
    expect(said(me(), party("Marcus Hale", { signing_order: 2 }), party("Elena Ruiz", { signing_order: 2 }))).toBe("Sign it, then it goes to Marcus Hale and Elena Ruiz");
    expect(said(party("Marcus Hale", { status: "signed" }), me({ signing_order: 2 }))).toBe("Sign it: you're the last one");
    expect(said(party("Lee Park", { role: "approver", status: "approved" }), me({ signing_order: 2 }))).toBe("Sign it: you're the last one");
    expect(said(me({ role: "approver" }), party("Marcus Hale", { signing_order: 2 }))).toBe("Approve it, then it goes to Marcus Hale");
  });
  it("waits for those ahead of the next one, not only for the reader", () => {
    const gary = party("Gary Moss", { signing_order: 3 });
    expect(said(me({ signing_order: 2 }), party("Marcus Hale", { status: "sent", signing_order: 2 }), gary)).toBe("Sign it: it goes to Gary Moss once you both have");
    // Someone after the reader whose link was already open is ahead of Gary too.
    expect(said(me(), party("Marcus Hale", { status: "viewed", signing_order: 2 }), party("Elena Ruiz", { status: "sent", signing_order: 2 }), gary)).toBe(
      "Sign it: it goes to Gary Moss once you all have",
    );
    expect(said(me({ signing_order: 2 }), party("Marcus Hale", { status: "signed", signing_order: 2 }), gary)).toBe("Sign it, then it goes to Gary Moss");
  });
  it("counts no one who's only copied, and says it's their turn when others sign alongside", () => {
    expect(said(me(), party("Priya Shah", { role: "cc", signing_order: 2 }))).toBe("Sign it");
    expect(said(me(), party("Marcus Hale", { status: "viewed" }))).toBe("Sign it: it's your turn");
  });
});
