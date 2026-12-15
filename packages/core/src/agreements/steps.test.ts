import { describe, expect, it } from "vitest";
import { signingSteps, stepNow, stepNumbers, type StepsAgreement, type StepsRecipient } from "./steps";

const NOW = new Date("2026-12-14T15:00:00Z");
const hours = (h: number) => new Date(NOW.getTime() + h * 3600_000).toISOString();
const DANA = { id: "u-dana" };

const party = (id: string, name: string, over: Partial<StepsRecipient> = {}): StepsRecipient => ({
  id,
  name,
  role: "signer",
  status: "pending",
  signing_order: 1,
  viewed_at: null,
  completed_at: null,
  in_app: false,
  ...over,
});
const dana = (over: Partial<StepsRecipient> = {}) => party("dana", "Dana Okafor", { in_app: true, ...over });
const marcus = (over: Partial<StepsRecipient> = {}) => party("marcus", "Marcus Hale", { signing_order: 2, ...over });
const lena = (over: Partial<StepsRecipient> = {}) => party("lena", "Lena Ortiz", { role: "cc", signing_order: 3, ...over });

const NOBODY: StepsAgreement["approval"] = {
  status: null,
  approver_id: null,
  approver_name: null,
  requested_at: null,
  decided_at: null,
  current: false,
  approver_can_decide: false,
};
const priya = (over: Partial<StepsAgreement["approval"]>): StepsAgreement["approval"] => ({
  ...NOBODY,
  approver_id: "u-priya",
  approver_name: "Priya Natarajan",
  requested_at: hours(-2),
  approver_can_decide: true,
  ...over,
});

const agreement = (over: Partial<StepsAgreement> = {}): StepsAgreement => ({
  status: "draft",
  client_name: "Bellhaven Marine Supply",
  owner_id: "u-dana",
  owner_name: "Dana Okafor",
  signing_order: true,
  sent_at: null,
  expires_at: null,
  completed_at: null,
  voided_at: null,
  recipients: [dana(), marcus(), lena()],
  me: { recipient_id: "dana" },
  approval: NOBODY,
  outbox: [],
  ...over,
});
const request = (recipient_id: string, to_name: string, handled_at: string | null, kind = "request") => ({ kind, recipient_id, to_name, handled_at });
const sent = (over: Partial<StepsAgreement> = {}) =>
  agreement({ status: "sent", sent_at: hours(-26), expires_at: hours(24 * 14), recipients: [dana({ status: "sent" }), marcus(), lena()], ...over });

const steps = (a: StepsAgreement) => signingSteps(a, DANA, NOW);
/** "label | detail | state" for each step. */
const read = (a: StepsAgreement) => steps(a).map((s) => `${s.label} | ${s.detail} | ${s.state}`);
const step = (a: StepsAgreement, key: string) => steps(a).find((s) => s.key === key);

describe("a draft's steps", () => {
  it("run from the draft, through who signs and in what order, to the client's record and the copies", () => {
    expect(read(agreement())).toEqual([
      "Draft | You're editing it | current",
      "You sign | First to sign | todo",
      "Marcus signs | Gets the link after you | todo",
      "Files to Clients | Bellhaven Marine Supply | todo",
      "Copies go out | To Marcus and Lena | todo",
    ]);
    expect(stepNow(steps(agreement()))).toBe(1);
  });

  it("say whose draft it is, when it isn't the reader's", () => {
    expect(step(agreement({ owner_id: "u-sam", owner_name: "Sam Reyes" }), "draft")?.detail).toBe("Sam's draft");
    expect(step(agreement({ owner_id: "u-gone", owner_name: null }), "draft")?.detail).toBe("Not sent yet");
  });

  it("ask who signs, while nobody does", () => {
    expect(read(agreement({ recipients: [] }))).toEqual([
      "Draft | You're editing it | current",
      "Who signs? | Add them in Recipients | todo",
      "Files to Clients | Bellhaven Marine Supply | todo",
    ]);
    // Someone copied in signs nothing.
    expect(step(agreement({ recipients: [lena()] }), "sign")?.tone).toBe("warn");
  });

  it("put everyone in one step when there's no order, and those who share a place in theirs", () => {
    expect(read(agreement({ signing_order: false })).slice(1, 2)).toEqual(["You and Marcus sign | In any order | todo"]);
    const shared = agreement({ recipients: [dana({ signing_order: 2 }), marcus({ signing_order: 2 }), party("ana", "Ana Ruiz", { signing_order: 3 })] });
    expect(read(shared).slice(1, 3)).toEqual(["You and Marcus sign | At the same time | todo", "Ana signs | Gets the link after both | todo"]);
    const three = agreement({ recipients: [dana(), marcus({ signing_order: 1 }), party("ana", "Ana Ruiz"), party("jo", "Jo Park", { signing_order: 2 })] });
    expect(read(three).slice(1, 3)).toEqual(["3 people sign | At the same time | todo", "Jo signs | Gets the link after all 3 | todo"]);
    expect(step(three, "sign:1")?.names).toBe("Dana Okafor, Marcus Hale and Ana Ruiz");
  });

  it("word an approver's part as approving, and tell apart two people who share a first name", () => {
    const a = agreement({ me: null, recipients: [party("m1", "Marcus Hale", { role: "approver" }), party("m2", "Marcus Lee", { signing_order: 2 })] });
    expect(read(a).slice(1, 3)).toEqual(["Marcus H. approves | First to approve | todo", "Marcus L. signs | Gets the link after Marcus H. | todo"]);
    const closer = agreement({ me: null, recipients: [party("m1", "Marcus Hale"), party("m2", "Marcus Hall", { signing_order: 2 })] });
    expect(read(closer).slice(1, 3)).toEqual(["Marcus Hale signs | First to sign | todo", "Marcus Hall signs | Gets the link after Marcus Hale | todo"]);
    const mixed = agreement({ signing_order: false, recipients: [dana(), marcus({ role: "approver" })] });
    expect(step(mixed, "sign:0")?.label).toBe("You and Marcus sign or approve");
  });

  it("promise a link only where everyone in a place gets one", () => {
    const a = agreement({ recipients: [marcus({ signing_order: 1 }), dana({ signing_order: 2 }), party("ana", "Ana Ruiz", { signing_order: 2 })] });
    expect(read(a)[2]).toBe("You and Ana sign | After Marcus | todo");
  });

  it("call people by a title or an organisation's whole name, not by its first word", () => {
    const a = agreement({ me: null, recipients: [party("e", "Dr. Elaine Marsh"), party("t", "The Smith Family Trust", { signing_order: 2 }), party("h", "Harbor Supply Co.", { signing_order: 3 })] });
    expect(steps(a).slice(1, 4).map((s) => s.label)).toEqual(["Dr. Marsh signs", "The Smith Family Trust signs", "Harbor Supply Co. signs"]);
  });

  it("has no copies to send when everyone is at the firm", () => {
    expect(step(agreement({ recipients: [dana()] }), "copies")).toBeUndefined();
    expect(step(agreement({ recipients: [dana()] }), "sign:1")?.detail).toBe("Once it's sent");
  });
});

describe("its approval to send", () => {
  const at = (approval: StepsAgreement["approval"]) => read(agreement({ approval })).slice(0, 2);

  it("is a step only once someone was asked", () => {
    expect(step(agreement(), "approval")).toBeUndefined();
    expect(at(priya({ status: "pending" }))).toEqual(["Draft | Ready for approval | done", "Priya approves | Asked 2h ago | current"]);
  });

  it("waits on the reader when they're the one asked, and says when the one asked no longer can", () => {
    expect(at(priya({ status: "pending", approver_id: "u-dana", approver_name: "Dana Okafor" }))[1]).toBe("You approve | Waiting on you | current");
    const stuck = agreement({ approval: priya({ status: "pending", approver_can_decide: false }) });
    expect(step(stuck, "approval")).toMatchObject({ detail: "Can't approve it any more", tone: "warn" });
  });

  it("goes back to the draft when changes were asked for, or it changed since", () => {
    expect(at(priya({ status: "changes" }))).toEqual(["Draft | Changes asked for | current", "Priya approves | Ask again before it's sent | todo"]);
    expect(at(priya({ status: "approved", current: false, decided_at: hours(-1) }))).toEqual([
      "Draft | Changed since it was approved | current",
      "Priya approves | Ask again before it's sent | todo",
    ]);
  });

  it("stays where it is once approved, until it's sent; then it's done", () => {
    const given = priya({ status: "approved", current: true, decided_at: hours(-1) });
    expect(at(given)).toEqual(["Draft | Approved as it is | done", "Priya approved | Ready to send | current"]);
    // What's kept once it's out: the approval it was sent with, whatever its fingerprint says now.
    expect(step(sent({ approval: { ...given, current: false } }), "approval")).toMatchObject({ label: "Priya approved", detail: "1h ago", state: "done" });
  });

  it("isn't ready to send, whoever approved it, while something still stops it going", () => {
    const given = priya({ status: "approved", current: true, decided_at: hours(-1) });
    expect(step(agreement({ approval: given, unready: true }), "approval")).toMatchObject({ label: "Priya approved", detail: "Not ready to send yet", tone: "warn", state: "current" });
  });

  it("tells the approver from a signer with the same first name, and one asked since the page was read", () => {
    const a = agreement({ approval: priya({ status: "pending", approver_name: "Marcus Lee", requested_at: hours(0.5) }) });
    expect(read(a).slice(1, 4)).toEqual(["Marcus L. approves | Asked just now | current", "You sign | First to sign | todo", "Marcus H. signs | Gets the link after you | todo"]);
  });

  it("isn't a step of an agreement sent without one", () => {
    expect(step(sent({ approval: priya({ status: "changes" }) }), "approval")).toBeUndefined();
  });
});

describe("out for signature", () => {
  it("is with whoever is first, then with the next", () => {
    expect(read(sent()).slice(0, 3)).toEqual(["Draft | Sent yesterday | done", "You sign | Your turn | current", "Marcus signs | Gets the link after you | todo"]);
    const next = sent({
      status: "viewed",
      recipients: [dana({ status: "signed", completed_at: hours(-3) }), marcus({ status: "viewed", viewed_at: hours(-1) }), lena()],
      outbox: [request("marcus", "Marcus Hale", hours(-2))],
    });
    expect(read(next).slice(1, 3)).toEqual(["You signed | 3h ago | done", "Marcus signs | Opened 1h ago | current"]);
    expect(stepNow(steps(next))).toBe(3);
  });

  it("asks the firm to pass on a link nobody has passed on yet", () => {
    const next = (handled: string | null, over: Partial<StepsRecipient> = {}) =>
      sent({ recipients: [dana({ status: "signed", completed_at: hours(-3) }), marcus({ status: "sent", ...over })], outbox: [request("marcus", "Marcus Hale", handled)] });
    expect(step(next(null), "sign:2")).toMatchObject({ detail: "Link to pass on", tone: "warn", state: "current" });
    expect(step(next(hours(-1)), "sign:2")).toMatchObject({ detail: "Hasn't opened it yet", tone: "blue" });
    // Opened, however it reached them: nothing to pass on.
    expect(step(next(null, { status: "viewed", viewed_at: hours(-1) }), "sign:2")?.detail).toBe("Opened 1h ago");
    // A reminder queued after it was first passed on waits too.
    const reminded = next(hours(-1));
    expect(step({ ...reminded, outbox: [request("marcus", "Marcus Hale", null, "reminder"), ...reminded.outbox] }, "sign:2")?.detail).toBe("Link to pass on");
  });

  it("never asks to pass a link to someone at the firm", () => {
    const a = sent({ me: null, recipients: [dana({ status: "sent" }), marcus()], outbox: [request("dana", "Dana Okafor", null)] });
    expect(step(a, "sign:1")).toMatchObject({ label: "Dana signs", detail: "Signs in Spector", tone: "blue" });
    const approver = sent({ me: null, recipients: [dana({ status: "sent", role: "approver" }), marcus()] });
    expect(step(approver, "sign:1")).toMatchObject({ label: "Dana approves", detail: "Approves in Spector" });
  });

  it("counts those who have signed when several sign together", () => {
    const together = (one: Partial<StepsRecipient>, two: Partial<StepsRecipient>) =>
      sent({ signing_order: false, me: null, recipients: [party("ana", "Ana Ruiz", one), marcus(two)], outbox: [request("ana", "Ana Ruiz", hours(-1)), request("marcus", "Marcus Hale", hours(-1))] });
    expect(step(together({ status: "sent" }, { status: "sent" }), "sign:0")?.detail).toBe("Nobody has opened it yet");
    expect(step(together({ status: "viewed" }, { status: "sent" }), "sign:0")?.detail).toBe("1 of 2 opened it");
    expect(step(together({ status: "signed", completed_at: hours(-1) }, { status: "sent" }), "sign:0")).toMatchObject({ label: "Ana and Marcus sign", detail: "1 of 2 signed", state: "current" });
  });

  it("says when its last day is near, over anything else", () => {
    expect(step(sent({ expires_at: hours(20) }), "sign:1")).toMatchObject({ label: "You sign", detail: "Expires in 20h", tone: "warn" });
  });
});

describe("how it ended", () => {
  const signed = [dana({ status: "signed", completed_at: hours(-30) }), marcus({ status: "signed", completed_at: hours(-2) }), lena()];

  it("signed: on the client's record at once, the copies still to pass on, then nothing left", () => {
    const done = (handled: string | null) =>
      agreement({
        status: "completed",
        sent_at: hours(-50),
        completed_at: hours(-2),
        recipients: signed,
        outbox: [request("marcus", "Marcus Hale", handled, "completed"), request("lena", "Lena Ortiz", hours(-1), "completed")],
      });
    expect(read(done(null)).slice(1)).toEqual([
      "You signed | Yesterday | done",
      "Marcus signed | 2h ago | done",
      "Filed to Clients | Bellhaven Marine Supply | done",
      "Copy to pass on | To Marcus | current",
    ]);
    expect(step(done(hours(-1)), "copies")).toMatchObject({ label: "Copies sent", detail: "To Marcus and Lena", state: "done" });
    expect(stepNow(steps(done(hours(-1))))).toBe(5);
  });

  it("signed by people at the firm alone: no copies", () => {
    const a = agreement({ status: "completed", sent_at: hours(-5), completed_at: hours(-1), recipients: [dana({ status: "signed", completed_at: hours(-1) })] });
    expect(steps(a).map((s) => s.state)).toEqual(["done", "done", "done"]);
  });

  it("declined: it stopped with whoever declined, and what came after never happened", () => {
    const a = agreement({ status: "declined", sent_at: hours(-50), recipients: [dana({ status: "signed", completed_at: hours(-30) }), marcus({ status: "declined", completed_at: hours(-2) }), party("ana", "Ana Ruiz", { signing_order: 3 })] });
    expect(read(a).slice(1)).toEqual([
      "You signed | Yesterday | done",
      "Marcus declined | 2h ago | stopped",
      "Ana signs | It didn't get this far | skipped",
      "Not filed to Clients | Bellhaven Marine Supply | skipped",
      "No copies sent | To Marcus and Ana | skipped",
    ]);
    expect(stepNow(steps(a))).toBe(3);
    expect(step(a, "sign:2")?.tone).toBe("danger");
  });

  it("declined by one of several at once: named, though others had signed", () => {
    const a = agreement({ status: "declined", signing_order: false, sent_at: hours(-5), recipients: [dana({ status: "signed", completed_at: hours(-3) }), marcus({ status: "declined", completed_at: hours(-2) })] });
    expect(step(a, "sign:0")).toMatchObject({ label: "Marcus declined", state: "stopped" });
  });

  it("expired or voided: it stopped with whoever hadn't signed", () => {
    const half = [dana({ status: "signed", completed_at: hours(-30) }), marcus({ status: "viewed" })];
    expect(step(agreement({ status: "expired", sent_at: hours(-99), expires_at: hours(-2), recipients: half }), "sign:2")).toMatchObject({
      label: "Marcus didn't sign",
      detail: "Expired 2h ago",
      state: "stopped",
      tone: "warn",
    });
    expect(step(agreement({ status: "voided", sent_at: hours(-99), voided_at: hours(-26), recipients: half }), "sign:2")).toMatchObject({ label: "Marcus didn't sign", detail: "Voided yesterday", state: "stopped" });
    expect(step(agreement({ status: "expired", signing_order: false, sent_at: hours(-99), expires_at: hours(-2), recipients: half }), "sign:0")?.label).toBe("Not everyone signed");
  });
});

describe("the number on a signature box", () => {
  it("is its signer's step, and nobody's who only gets a copy", () => {
    expect(stepNumbers(steps(agreement()))).toEqual({ dana: 2, marcus: 3 });
    expect(stepNumbers(steps(agreement({ approval: priya({ status: "pending" }) })))).toEqual({ dana: 3, marcus: 4 });
  });
});
