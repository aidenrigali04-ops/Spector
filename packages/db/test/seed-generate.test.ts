import { describe, expect, it } from "vitest";
import { ATTORNEYS, generateFirm, HAND_MADE, PRACTICE_AREAS, SEED_NOW, type SyntheticFirm, type SyntheticMatter } from "../seed/generate";

/*
 * The generated firm behind the Clients index: 145 clients around the five hand-made ones in
 * seed.ts, with their contacts, matters, parties, activity and tasks. It must be the same every
 * run, stay fictional, and give every view and filter on the index something to show.
 */
const firm: SyntheticFirm = generateFirm(20261206);
const now = SEED_NOW.toISOString();
const DAY = 86_400_000;

const byName = new Map(firm.clients.map((c) => [c.name, c]));
const peopleByKey = new Map(firm.people.map((p) => [p.key, p]));
const mattersByNumber = new Map(firm.matters.map((m) => [m.number, m]));

describe("the generated firm", () => {
  it("is the same firm every time for the same seed, and another firm for another seed", () => {
    expect(generateFirm(20261206)).toEqual(firm);
    expect(generateFirm(7).clients.map((c) => c.name)).not.toEqual(firm.clients.map((c) => c.name));
  });

  it("has 145 clients with unique names, none of them a hand-made client's", () => {
    expect(firm.clients).toHaveLength(145);
    expect(byName.size).toBe(145);
    for (const h of HAND_MADE) expect(byName.has(h.name)).toBe(false);
  });

  it("numbers the clients 1001 to 1150 around the hand-made ones, in the order the firm took them on", () => {
    const reserved = new Set<number>(HAND_MADE.map((h) => h.number));
    const expected = Array.from({ length: 150 }, (_, i) => 1001 + i).filter((n) => !reserved.has(n));
    expect(firm.clients.map((c) => c.number).sort((a, b) => a - b)).toEqual(expected);

    const all = [
      ...firm.clients.map((c) => ({ number: c.number, on: c.createdAt.slice(0, 10) })),
      ...HAND_MADE.map((h) => ({ number: h.number, on: h.createdOn })),
    ].sort((a, b) => a.number - b.number);
    for (let i = 1; i < all.length; i++) expect(all[i]!.on >= all[i - 1]!.on, `client ${all[i]!.number}`).toBe(true);
  });

  it("puts every email on a reserved .example domain and every phone in 555-0100 to 555-0199", () => {
    const emails = [...firm.clients, ...firm.people].flatMap((x) => (x.email ? [x.email] : []));
    const phones = [...firm.clients, ...firm.people].flatMap((x) => (x.phone ? [x.phone] : []));
    expect(emails.length).toBeGreaterThan(200);
    for (const e of emails) expect(e).toMatch(/^[a-z0-9._-]+@([a-z0-9-]+\.)+example$/);
    for (const p of phones) expect(p).toMatch(/^\(\d{3}\) 555-01\d\d$/);
    for (const c of firm.clients) if (c.domain) expect(c.domain).toMatch(/^[a-z0-9]([a-z0-9-]*[a-z0-9])?\.example$/);
  });

  it("has clients in every status, for every attorney and in every practice area, of both kinds", () => {
    expect(new Set(firm.clients.map((c) => c.status))).toEqual(new Set(["lead", "client", "former"]));
    expect(new Set(firm.clients.map((c) => c.responsible))).toEqual(new Set(ATTORNEYS));
    expect(new Set(firm.clients.map((c) => c.practiceArea))).toEqual(new Set(PRACTICE_AREAS));
    expect(new Set(firm.clients.map((c) => c.kind))).toEqual(new Set(["organization", "person"]));
  });

  it("has a client whose name runs past 100 characters, and José Álvarez", () => {
    expect(firm.clients.some((c) => c.name.length > 100 && c.name.length <= 200)).toBe(true);
    expect(byName.get("José Álvarez")).toMatchObject({ kind: "person" });
  });

  it("dates nothing after now; leads aren't clients yet, and everyone else has a client-since date", () => {
    for (const c of firm.clients) {
      expect(c.createdAt <= now).toBe(true);
      if (c.status === "lead") expect(c.clientSince).toBeNull();
      else expect(c.clientSince! >= c.createdAt.slice(0, 10) && c.clientSince! <= now.slice(0, 10)).toBe(true);
    }
    for (const m of firm.matters) {
      expect(m.openedOn <= now.slice(0, 10)).toBe(true);
      if (m.closedOn) expect(m.closedOn >= m.openedOn && m.closedOn <= now.slice(0, 10)).toBe(true);
    }
    for (const p of firm.people) expect(p.createdAt <= now, p.key).toBe(true);
    for (const a of firm.activities) expect(a.occurredAt <= now).toBe(true);
    for (const t of firm.tasks) if (t.completedAt) expect(t.completedAt <= now).toBe(true);
  });

  it("keeps matters true to their client: numbered after it, closed only when former, intake only for leads", () => {
    for (const m of firm.matters) {
      const c = byName.get(m.client)!;
      expect(c, m.number).toBeDefined();
      expect(m.number).toMatch(new RegExp(`^${c.number}\\.\\d{3}$`));
      expect(m.status === "closed").toBe(m.closedOn !== null);
      if (c.status === "former") expect(m.status).toBe("closed");
      if (c.status === "lead") expect(m.status).toBe("intake");
      expect(m.openedOn >= c.createdAt.slice(0, 10)).toBe(true);
    }
    expect(mattersByNumber.size).toBe(firm.matters.length);
  });

  it("points every party, activity and task at records that exist, and pins at most one note per client", () => {
    for (const p of firm.parties) {
      expect(mattersByNumber.has(p.matter), p.matter).toBe(true);
      expect(Number(Boolean(p.person)) + Number(Boolean(p.organization))).toBe(1);
      if (p.person) expect(peopleByKey.has(p.person), p.person).toBe(true);
    }
    for (const x of [...firm.activities, ...firm.tasks]) {
      expect(byName.has(x.client), x.client).toBe(true);
      if (x.matter) expect(mattersByNumber.get(x.matter)?.client).toBe(x.client);
      if (x.person) expect(peopleByKey.has(x.person), x.person).toBe(true);
    }
    for (const p of firm.people) if (p.client) expect(byName.has(p.client), p.client).toBe(true);
    expect(new Set(firm.people.map((p) => p.key)).size).toBe(firm.people.length);

    const pins = firm.activities.filter((a) => a.pinned);
    expect(pins.every((a) => a.kind === "note")).toBe(true);
    expect(new Set(pins.map((a) => a.client)).size).toBe(pins.length);
  });

  it("gives every organization that's more than a lead exactly one primary contact", () => {
    for (const c of firm.clients.filter((x) => x.kind === "organization" && x.status !== "lead")) {
      const primary = firm.people.filter((p) => p.client === c.name && p.roles.includes("primary_contact"));
      expect(primary, c.name).toHaveLength(1);
    }
  });

  it("gives every last-activity filter something to find, including Rachel's quiet clients", () => {
    // Last activity, as the database will work it out: the latest call, meeting, note or completed task.
    const last = new Map<string, string>();
    const touch = (client: string, at: string) => {
      if (!last.has(client) || last.get(client)! < at) last.set(client, at);
    };
    for (const a of firm.activities) touch(a.client, a.occurredAt);
    for (const t of firm.tasks) if (t.completedAt) touch(t.client, t.completedAt);

    const age = (c: string) => (last.has(c) ? (SEED_NOW.getTime() - Date.parse(last.get(c)!)) / DAY : null);
    const ages = firm.clients.map((c) => age(c.name));
    expect(ages.filter((a) => a !== null && a <= 7).length).toBeGreaterThan(10);
    expect(ages.filter((a) => a !== null && a > 7 && a <= 30).length).toBeGreaterThan(10);
    expect(ages.filter((a) => a !== null && a > 30 && a <= 90).length).toBeGreaterThan(5);
    expect(ages.filter((a) => a !== null && a > 90).length).toBeGreaterThan(10);
    expect(ages.filter((a) => a === null).length).toBeGreaterThan(2);
    expect(firm.clients.filter((c) => c.responsible === "rachel" && (age(c.name) ?? Infinity) > 30).length).toBeGreaterThan(3);
  });

  it("leaves some tasks overdue, for the Needs attention view, but not for most clients", () => {
    const overdue = new Set(firm.tasks.filter((t) => !t.completedAt && t.dueAt && t.dueAt < now).map((t) => t.client));
    expect(overdue.size).toBeGreaterThan(5);
    expect(overdue.size).toBeLessThan(30);
  });
});

/** The firm's default pipelines (Task 17): each practice area's work stages, and when an intake stage stalls. */
const WORK: Record<string, string[]> = {
  Commercial: ["Drafting", "Negotiating", "Signing"],
  Corporate: ["Term sheet", "Diligence", "Drafting", "Negotiating", "Signing", "Closing"],
  Employment: ["Investigation", "Agency charge", "Drafting", "Negotiating", "Mediation"],
  Family: ["Drafting", "Filing", "Discovery", "Negotiating", "Mediation", "Hearing", "Finalization"],
  "Intellectual property": ["Clearance search", "Drafting", "Filed", "Office action", "Negotiating", "Registered"],
  Litigation: ["Pleadings", "Discovery", "Motion practice", "Settlement talks", "Trial prep"],
  "Real estate": ["Contract", "Due diligence", "Filing", "Negotiating", "Signing", "Closing"],
  "Trusts & estates": ["Drafting", "Signing", "Funding", "Petition filed", "Administration", "Distribution"],
};
const STALLS_AFTER: Record<string, number> = { "New lead": 1, Consultation: 7, Conflicts: 3, Engagement: 7 };
const WORK_STALLS_AFTER = 30;
const today = SEED_NOW.toISOString().slice(0, 10);
const daysSince = (day: string) => Math.round((Date.parse(today) - Date.parse(day)) / DAY);

describe("the firm's pipelines", () => {
  it("every open matter's work stage is a stage of its practice area's pipeline", () => {
    for (const m of firm.matters) {
      if (m.status === "open") expect(WORK[m.practiceArea], `${m.number} ${m.workStage}`).toContain(m.workStage);
      else expect(m.workStage, m.number).toBeNull();
    }
    // Every stage of every pipeline has a matter in it somewhere, or most do.
    const used = new Set(firm.matters.filter((m) => m.status === "open").map((m) => `${m.practiceArea}|${m.workStage}`));
    expect(used.size).toBeGreaterThan(20);
  });

  it("intake matters fill all four intake stages, and their conflicts and engagement fit the stage", () => {
    const intake = firm.matters.filter((m) => m.status === "intake");
    expect(new Set(intake.map((m) => m.intakeStage))).toEqual(new Set(["New lead", "Consultation", "Conflicts", "Engagement"]));
    for (const m of firm.matters) {
      const fits = { conflicts: m.conflicts, engagement: m.engagement };
      switch (m.intakeStage) {
        case "New lead":
        case "Consultation":
          expect(fits, m.number).toEqual({ conflicts: "not_started", engagement: "not_sent" });
          break;
        case "Conflicts":
          expect(["in_review", "cleared"], m.number).toContain(m.conflicts);
          expect(m.engagement, m.number).toBe("not_sent");
          break;
        case "Engagement":
          expect(m.conflicts, m.number).toBe("cleared");
          expect(["sent", "not_sent"], m.number).toContain(m.engagement);
          expect(m.feeTerms, m.number).not.toBeNull();
          break;
        case "Open":
        case "Closed":
          expect(m.status, m.number).toBe(m.intakeStage.toLowerCase());
          expect(fits, m.number).toEqual({ conflicts: "cleared", engagement: "signed" });
          // What Open requires: a practice area (every generated matter has one), fee terms and a lead.
          expect(m.feeTerms, m.number).not.toBeNull();
          break;
      }
      if (m.status === "intake") expect(Object.keys(STALLS_AFTER), m.number).toContain(m.intakeStage);
    }
    expect(new Set(firm.matters.map((m) => m.conflicts))).toEqual(new Set(["not_started", "in_review", "cleared"]));
    expect(firm.matters.every((m) => m.originating !== null)).toBe(true);
    expect(firm.matters.filter((m) => m.jurisdiction !== null).length).toBeGreaterThan(200);
  });

  it("at least three intake matters and two open matters have stalled", () => {
    const stalled = (m: SyntheticMatter) =>
      m.status === "intake" ? m.enteredDaysAgo > STALLS_AFTER[m.intakeStage]! : m.status === "open" && m.enteredDaysAgo > WORK_STALLS_AFTER;
    const open = firm.matters.filter((m) => m.status === "open");
    expect(firm.matters.filter((m) => m.status === "intake" && stalled(m)).length).toBeGreaterThanOrEqual(3);
    expect(open.filter(stalled).length).toBeGreaterThanOrEqual(2);
    // A board that's mostly red is a board nobody reads.
    expect(open.filter(stalled).length).toBeLessThan(open.length / 4);
    // Nothing entered its stage before the matter came in, after it closed, or after the last workday.
    for (const m of firm.matters) {
      expect(m.enteredDaysAgo, m.number).toBeLessThanOrEqual(daysSince(m.openedOn));
      expect(m.enteredDaysAgo, m.number).toBeGreaterThanOrEqual(2);
      if (m.closedOn) expect(m.enteredDaysAgo, m.number).toBe(daysSince(m.closedOn));
    }
  });

  it("the firm is otherwise the one the tests know", () => {
    expect(firm.clients.length + HAND_MADE.length).toBe(150);
    expect(firm.people).toHaveLength(220);
    expect(firm.matters).toHaveLength(229);
    expect(["intake", "open", "closed"].map((s) => firm.matters.filter((m) => m.status === s).length)).toEqual([8, 82, 139]);
    expect(firm.parties).toHaveLength(243);
    expect(firm.activities).toHaveLength(707);
    expect(firm.tasks).toHaveLength(278);
  });
});

