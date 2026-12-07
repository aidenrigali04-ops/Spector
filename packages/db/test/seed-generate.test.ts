import { describe, expect, it } from "vitest";
import { ATTORNEYS, generateFirm, HAND_MADE, PRACTICE_AREAS, SEED_NOW, type SyntheticFirm } from "../seed/generate";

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
