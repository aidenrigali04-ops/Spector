"use server";

import { checkProperty, REQUIRED_MESSAGE, suggestMatterNumber, type ConflictsStatus, type NumberedMatter, type PropertyValue, type RequirableProperty, type SuggestedNumber } from "@spector/core";
import { dayIn } from "@spector/core/meetings";
import { refresh } from "next/cache";
import { z } from "zod";
import { moreColumnCards, type Card } from "@/server/crm/board";
import type { Queryable } from "@spector/db";
import type { PartyRole } from "@/server/crm/conflicts";
import { personWithEmail } from "@/server/crm/people";
import { Where } from "@/server/crm/query";
import { viewOnlyWords } from "@/server/crm/view-only";
import { asViewer, call, row, rows, tryAsViewer } from "@/server/sql";
import { saveProperty, type SaveResult } from "../clients/property-actions";

/*
 * What a matter's record does beyond editing a property: move it between stages, run its conflict
 * search, and record what the search's review decided. Each runs as the signed-in person, so the
 * database decides what they may do, and each reads the record again when it changed something.
 */

/** Why a matter couldn't go where it was dropped, in the order a person can act on it. */
export type MoveResult =
  | { ok: true }
  | { ok: false; reason: "missing" | "stale" | "failed" }
  /** It was shared with them to view. */
  | { ok: false; reason: "view_only" }
  /** It closes through its checklist, and opens again with a reason: both on its closing page. */
  | { ok: false; reason: "closing" | "reopening" }
  /** It isn't where the person saw it: where it is now, who moved it there and when. */
  | { ok: false; reason: "changed"; stage: { id: string; name: string } | null; by: string | null; at: string | null }
  /** Open waits for cleared conflicts and a signed engagement. */
  | { ok: false; reason: "not_ready"; blockers: ("conflicts" | "engagement")[] }
  /** The stage needs these first, in the order the record lists them. */
  | { ok: false; reason: "required"; missing: RequirableProperty[] };

const Move = z.object({ id: z.uuid(), stageId: z.uuid(), expectedStageId: z.uuid().nullable() });

type MoveAnswer =
  | { moved: true }
  | { moved: false; reason: "missing" | "stale" | "closing" | "reopening" }
  | { moved: false; reason: "changed"; stage: { id: string; name: string } | null; by: string | null; at: string | null }
  | { moved: false; reason: "not_ready"; blockers: ("conflicts" | "engagement")[] }
  | { moved: false; reason: "required"; missing: RequirableProperty[] };

async function move(input: z.infer<typeof Move>): Promise<MoveResult> {
  const { data: answer, error } = await tryAsViewer((q) =>
    call<MoveAnswer>(q, "public.move_matter(target => $1, to_stage => $2, expected_stage => $3)", [input.id, input.stageId, input.expectedStageId ?? null]),
  );
  if (error) {
    if (viewOnlyWords(error)) return { ok: false, reason: "view_only" };
    console.error("[spector] Could not move a matter", error);
    return { ok: false, reason: "failed" };
  }
  if (answer.moved) return { ok: true };
  switch (answer.reason) {
    case "changed":
      return { ok: false, reason: "changed", stage: answer.stage, by: answer.by, at: answer.at };
    case "not_ready":
      return { ok: false, reason: "not_ready", blockers: answer.blockers };
    case "required":
      return { ok: false, reason: "required", missing: answer.missing };
    default:
      return { ok: false, reason: answer.reason };
  }
}

/**
 * Moves a matter into a stage, from the stage the person saw it in. A move, or a refusal because the
 * record on screen is out of date, reads the record again; a refusal the person can act on leaves it.
 */
export async function moveMatter(input: { id: string; stageId: string; expectedStageId: string | null }): Promise<MoveResult> {
  const parsed = Move.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "stale" };
  const result = await move(parsed.data);
  if (result.ok || result.reason === "changed" || result.reason === "stale" || result.reason === "not_ready") refresh();
  return result;
}

/** `changed`: somebody else leads the matter by now, so nobody was added. `denied`: whoever asked doesn't manage its team (any more). */
export type AddLeadResult = "added" | "changed" | "denied" | "failed";

/** Puts the lead attorney the page shows on the matter's team as a lead, for whoever manages the team. */
export async function addLeadToTeam(input: { id: string; leadId: string }): Promise<AddLeadResult> {
  const parsed = z.object({ id: z.uuid(), leadId: z.uuid() }).safeParse(input);
  if (!parsed.success) return "failed";
  const theirs = [parsed.data.id, parsed.data.leadId];
  const { data: on, error } = await tryAsViewer(async (q) => {
    await q.query(
      `insert into public.matter_team (matter_id, workspace_id, user_id, role)
       select m.id, m.workspace_id, m.lead_id, 'lead' from public.matters m where m.id = $1 and m.lead_id = $2 and m.deleted_at is null
       on conflict (matter_id, user_id) do nothing`,
      theirs,
    );
    const { rows } = await q.query(
      `select 1 from public.matters m join public.matter_team t on t.matter_id = m.id and t.user_id = m.lead_id
       where m.id = $1 and m.lead_id = $2 and m.deleted_at is null`,
      theirs,
    );
    return rows.length > 0;
  });
  if (error && error.code !== "42501") console.error("[spector] Could not add a matter's lead to its team", error);
  // What the page shows is read again either way.
  refresh();
  if (error) return error.code === "42501" ? "denied" : "failed";
  return on ? "added" : "changed";
}

/** What the person filled in for a stage that needs it: the value, as its field holds it. */
export type FillValues = Partial<Record<RequirableProperty, string>>;

/** `joined` is the new lead attorney, by name, when saving them put them on the matter's team: they stay on it whether or not the matter moved. */
export type FillResult = { joined?: string } & (
  | { ok: true }
  | Exclude<MoveResult, { ok: true }>
  /** What to fix in each field. */
  | { ok: false; reason: "invalid"; errors: Partial<Record<RequirableProperty, string>> }
  /** Someone else set one of them first: theirs stands, and the matter stayed where it was. */
  | { ok: false; reason: "taken"; property: RequirableProperty; by: string | null; at: string | null }
);

const ORDER: RequirableProperty[] = ["practice_area", "jurisdiction", "fee_terms", "lead_id", "originating_id"];
const Fill = Move.extend({ values: z.partialRecord(z.enum(ORDER), z.string().max(300)) });

const same = (a: PropertyValue, b: PropertyValue) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * Saves what a stage needs, then moves the matter into it. Every value is checked before any is
 * saved. Each saves only while the property is still empty, so nothing someone set meanwhile is
 * overwritten: theirs stands and the move waits for the person to look.
 */
export async function fillAndMove(input: { id: string; stageId: string; expectedStageId: string | null; values: FillValues }): Promise<FillResult> {
  const parsed = Fill.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "failed" };
  const { id, values } = parsed.data;
  const asked = ORDER.filter((p) => p in values);

  const errors: Partial<Record<RequirableProperty, string>> = {};
  const checked = new Map<RequirableProperty, PropertyValue>();
  for (const property of asked) {
    const result = checkProperty("matter", property, values[property] === "" ? null : values[property]);
    if (!result.ok) errors[property] = result.message;
    else if (result.value === null) errors[property] = REQUIRED_MESSAGE[property];
    else checked.set(property, result.value);
  }
  if (Object.keys(errors).length) return { ok: false, reason: "invalid", errors };

  let saved = false;
  let joined: string | undefined;
  const answer = (result: FillResult): FillResult => (joined ? { ...result, joined } : result);
  for (const [property, value] of checked) {
    const result: SaveResult = await saveProperty({ object: "matter", id, property, expected: null, value });
    if (result.ok) {
      saved = true;
      joined = result.joined ?? joined;
      continue;
    }
    // Already holding this value (an earlier try saved it before failing on the next): nothing to do.
    if (result.reason === "changed" && same(result.value, value)) continue;
    if (saved || result.reason === "changed") refresh();
    if (result.reason === "changed") return answer({ ok: false, reason: "taken", property, by: result.by, at: result.at });
    if (result.reason === "invalid") return answer({ ok: false, reason: "invalid", errors: { [property]: result.message } });
    return answer({ ok: false, reason: result.reason });
  }

  const moved = await move(parsed.data);
  if (saved || moved.ok || moved.reason === "changed" || moved.reason === "stale" || moved.reason === "not_ready") refresh();
  return answer(moved);
}

/** `partial`: the person can't see every party (one is behind a wall), so their search wasn't run or kept. */
export type SearchResult = { ok: true; hits: number } | { ok: false; reason: "missing" | "partial" | "view_only" | "failed" };

/** Runs the matter's conflict search: the client's name and each party's. The matter goes to In review. */
export async function checkConflicts(id: string): Promise<SearchResult> {
  if (!z.uuid().safeParse(id).success) return { ok: false, reason: "missing" };
  const { data: answer, error } = await tryAsViewer((q) =>
    call<{ checked: true; hits: unknown[] } | { checked: false; reason: "missing" | "partial" }>(q, "public.check_matter_conflicts(target => $1)", [id]),
  );
  if (error) {
    if (viewOnlyWords(error)) return { ok: false, reason: "view_only" };
    console.error("[spector] Could not run a matter's conflict search", error);
    return { ok: false, reason: "failed" };
  }
  if (!answer.checked) {
    // A party went behind a wall after the page loaded: the record reads again and says so.
    if (answer.reason === "partial") refresh();
    return { ok: false, reason: answer.reason === "partial" ? "partial" : "missing" };
  }
  refresh();
  return { ok: true, hits: answer.hits.length };
}

/** What the search's review decided: cleared, or a conflict. Saved only while it's still what the person saw. */
export async function decideConflicts(input: { id: string; expected: ConflictsStatus; value: ConflictsStatus }): Promise<SaveResult> {
  const result = await saveProperty({ object: "matter", id: input.id, property: "conflicts_status", expected: input.expected, value: input.value });
  // Refused because a party joined after the search: the record reads again and shows why.
  if (result.ok || result.reason === "changed" || result.reason === "invalid") refresh();
  return result;
}

export type RecheckResult =
  | { ok: true; status: "reopened" | "kept" }
  /** missing: not one this person was asked. decided: answered already (`status` says how). walled: a party they can't see. */
  | { ok: false; reason: "missing" | "decided" | "reason" | "walled" | "invalid" | "view_only" | "failed"; status?: string };

const Recheck = z.object({ id: z.uuid(), decision: z.enum(["reopen", "keep"]), reason: z.string().max(2000) });

/**
 * The conflicts reviewer's answer to a party added after clearing: reopen the check (the matter goes In
 * review) or keep it cleared. A reason is required; the database takes one answer.
 */
export async function decideRecheck(input: { id: string; decision: "reopen" | "keep"; reason: string }): Promise<RecheckResult> {
  const parsed = Recheck.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "invalid" };
  if (!parsed.data.reason.trim()) return { ok: false, reason: "reason" };
  const { data: answer, error } = await tryAsViewer((q) =>
    call<{ decided: true; status: "reopened" | "kept" } | { decided: false; reason: "missing" | "decided" | "reason" | "walled" | "invalid"; status?: string }>(
      q,
      "public.decide_conflict_recheck(target => $1, decision => $2, why => $3)",
      [parsed.data.id, parsed.data.decision, parsed.data.reason],
    ),
  );
  if (error) {
    if (viewOnlyWords(error)) return { ok: false, reason: "view_only" };
    console.error("[spector] Could not answer a conflicts recheck", error);
    return { ok: false, reason: "failed" };
  }
  if (answer.decided) {
    refresh();
    return { ok: true, status: answer.status };
  }
  if (answer.reason === "decided" || answer.reason === "walled") refresh();
  return { ok: false, reason: answer.reason, ...(answer.status ? { status: answer.status } : {}) };
}

export type AliasResult = { ok: true } | { ok: false; reason: "invalid" | "missing" | "taken" | "view_only" | "failed" };

const Alias = z.object({ kind: z.enum(["person", "client", "party"]), target: z.uuid(), alias: z.string().trim().min(1).max(200) });

/** Another name a party is known by: the person's, the client's, or the organization party's own. */
export async function addAlias(input: { kind: "person" | "client" | "party"; target: string; alias: string }): Promise<AliasResult> {
  const parsed = Alias.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "invalid" };
  const { data: answer, error } = await tryAsViewer((q) =>
    call<{ added: true } | { added: false; reason: "invalid" | "missing" | "taken" }>(q, "public.add_name_alias(kind => $1, target => $2, alias => $3)", [
      parsed.data.kind,
      parsed.data.target,
      parsed.data.alias,
    ]),
  );
  if (error) {
    if (viewOnlyWords(error)) return { ok: false, reason: "view_only" };
    console.error("[spector] Could not add an alias", error);
    return { ok: false, reason: "failed" };
  }
  if (!answer.added) return { ok: false, reason: answer.reason };
  refresh();
  return { ok: true };
}

export async function removeAlias(id: string): Promise<AliasResult> {
  if (!z.uuid().safeParse(id).success) return { ok: false, reason: "missing" };
  const { data: answer, error } = await tryAsViewer((q) => call<{ removed: boolean }>(q, "public.remove_name_alias(target => $1)", [id]));
  if (error) {
    if (viewOnlyWords(error)) return { ok: false, reason: "view_only" };
    console.error("[spector] Could not remove an alias", error);
    return { ok: false, reason: "failed" };
  }
  refresh();
  return answer.removed ? { ok: true } : { ok: false, reason: "missing" };
}

export type MoreResult = { ok: true; cards: Card[]; count: number } | { ok: false; reason: "missing" | "failed" };

const More = z.object({ search: z.string().max(4000), stageId: z.uuid(), offset: z.number().int().min(0).max(100_000) });

/**
 * The next cards of one board column, after the `offset` already shown, for the board at `search`
 * (the address's query string, read as the page reads it). Reads only; nothing is refreshed.
 */
export async function moreCards(input: { search: string; stageId: string; offset: number }): Promise<MoreResult> {
  const parsed = More.safeParse(input);
  if (!parsed.success) return { ok: false, reason: "missing" };
  try {
    const page = await moreColumnCards(parsed.data.search, parsed.data.stageId, parsed.data.offset);
    return page ? { ok: true, ...page } : { ok: false, reason: "missing" };
  } catch (error) {
    console.error("[spector] Could not read more of a board column", error);
    return { ok: false, reason: "failed" };
  }
}

/* ───────────────────────────── a matter's parties ───────────────────────────── */

const PARTY_ROLES = [
  "adverse_party",
  "opposing_counsel",
  "co_counsel",
  "related_party",
  "witness",
  "expert",
  "referral_source",
  "decision_maker",
  "billing_contact",
] as const satisfies readonly PartyRole[];

/** A role as a sentence says it: "already a witness", "already opposing counsel". */
const AS: Record<PartyRole, string> = {
  adverse_party: "an adverse party",
  opposing_counsel: "opposing counsel",
  co_counsel: "co-counsel",
  related_party: "a related party",
  witness: "a witness",
  expert: "an expert",
  referral_source: "a referral source",
  decision_maker: "a decision maker",
  billing_contact: "a billing contact",
};

const STANDING: Record<string, string> = { lead: "Lead", client: "Client", former: "Former client" };
const MATTER_GONE = "This matter was deleted, or you no longer have access to it.";
const PARTY_GONE = "They were taken off this matter a moment ago.";

/** Someone or something Add party found by name. */
export interface FoundParty {
  kind: "person" | "client";
  id: string;
  name: string;
  /** A person's job and where; a client's standing with the firm. */
  detail: string | null;
}

const Find = z.object({ matterId: z.uuid(), query: z.string().max(200) });

/**
 * People and clients whose names match `query`, for a matter's Add party: up to 8, by name. The
 * matter's own client isn't offered: it's the matter's client, not a party to it. Reads only.
 */
export async function findParties(input: { matterId: string; query: string }): Promise<FoundParty[]> {
  const parsed = Find.safeParse(input);
  if (!parsed.success) return [];
  const { matterId, query } = parsed.data;
  return asViewer(async (q, viewer) => {
    const firm = viewer.firm.id;
    const matter = await row<{ client_id: string }>(q, "select client_id from public.matters where workspace_id = $1 and id = $2 and deleted_at is null", [firm, matterId]);
    if (!matter) return [];
    const people = new Where();
    people.and(`workspace_id = ${people.p(firm)}`).and("record = 'person'");
    const before = people.params.length;
    people.search(query, { matterNumbers: false });
    if (people.params.length === before) return [];
    const clients = new Where();
    clients.and(`workspace_id = ${clients.p(firm)}`).and("deleted_at is null").and(`id <> ${clients.p(matter.client_id)}`);
    clients.search(query, { matterNumbers: false });
    const [found, firmClients] = await Promise.all([
      rows<{ id: string; name: string; title: string | null; company: string | null; client_name: string | null }>(
        q,
        `select id, name, title, company, client_name from public.person_index ${people} order by sort_name, id limit 8`,
        people.params,
      ),
      rows<{ id: string; name: string; status: string }>(
        q,
        `select id, name, status from public.clients ${clients} order by name_folded, id limit 8`,
        clients.params,
      ),
    ]);
    const all: FoundParty[] = [
      ...found.map((p) => ({
        kind: "person" as const,
        id: p.id,
        name: p.name,
        detail: [p.title, p.company ?? p.client_name].filter(Boolean).join(" at ") || null,
      })),
      ...firmClients.map((c) => ({ kind: "client" as const, id: c.id, name: c.name, detail: STANDING[c.status] ?? null })),
    ];
    return all.sort((a, b) => a.name.localeCompare(b.name)).slice(0, 8);
  });
}

/** Who Add party adds: found by name, an organization named only on this matter, or someone new to People. */
export type PartyWho =
  | { kind: "person"; id: string }
  | { kind: "client"; id: string }
  | { kind: "organization"; name: string }
  | { kind: "new"; firstName: string; lastName: string; email: string; company: string };

export type PartyField = "who" | "role" | "firstName" | "lastName" | "email" | "company";
export type PartyResult = { ok: true; id: string } | { ok: false; message: string; field?: PartyField };
/** A party's change: the party saved (its id), or why not. */
export type PartyDone = { ok: true; id: string } | { ok: false; message: string };

const Role = z.enum(PARTY_ROLES, { error: "Choose a role." });
const Add = z.object({
  matterId: z.uuid(),
  role: Role,
  who: z.discriminatedUnion(
    "kind",
    [
      z.object({ kind: z.literal("person"), id: z.uuid() }),
      z.object({ kind: z.literal("client"), id: z.uuid() }),
      z.object({
        kind: z.literal("organization"),
        name: z.string().trim().min(2, "Type the organization's full name.").max(200, "Keep the name under 200 characters."),
      }),
      z.object({
        kind: z.literal("new"),
        firstName: z.string().trim().min(1, "Enter a first name.").max(100, "Keep the first name under 100 characters."),
        lastName: z.string().trim().max(100, "Keep the last name under 100 characters."),
        email: z
          .string()
          .trim()
          .max(320, "Keep the email address under 320 characters.")
          .refine((v) => !v || /^[^@\s]+@[^@\s]+$/.test(v), "Enter an email address, like name@example.com."),
        company: z.string().trim().max(200, "Keep the company under 200 characters."),
      }),
    ],
    { error: "Choose who to add." },
  ),
});

const PARTY_FIELDS = new Set<string>(["firstName", "lastName", "email", "company"]);

function fieldOf(path: PropertyKey[]): PartyField | undefined {
  if (path[0] === "role") return "role";
  if (path[0] !== "who") return undefined;
  return PARTY_FIELDS.has(String(path[1])) ? (String(path[1]) as PartyField) : "who";
}

/** The name a refusal says. */
async function nameOf(q: Queryable, firm: string, who: PartyWho): Promise<string> {
  if (who.kind === "organization") return who.name;
  if (who.kind === "new") return [who.firstName, who.lastName].filter(Boolean).join(" ");
  if (who.kind === "client") {
    const c = await row<{ name: string }>(q, "select name from public.clients where workspace_id = $1 and id = $2", [firm, who.id]);
    return c?.name ?? "This client";
  }
  const p = await row<{ first_name: string; last_name: string | null }>(q, "select first_name, last_name from public.people where workspace_id = $1 and id = $2", [firm, who.id]);
  return p ? [p.first_name, p.last_name].filter(Boolean).join(" ") : "This person";
}

type AddAnswer = { added: true; id: string } | { added: false; reason: "invalid" | "missing" | "gone" | "taken" };

/**
 * Adds someone to a matter in a role. One name holds a role once; someone taken off the role comes
 * back as they were. Someone new joins People with no client first. The record reads again.
 */
export async function addParty(input: { matterId: string; role: PartyRole | ""; who: PartyWho | null }): Promise<PartyResult> {
  const parsed = Add.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    const field = fieldOf(issue.path);
    return field ? { ok: false, message: issue.message, field } : { ok: false, message: MATTER_GONE };
  }
  const { matterId, role, who } = parsed.data;

  // Someone new is made first, in a step of its own: if adding them as a party then fails, they stay in
  // People, and trying again finds them by email.
  let person: string | null = who.kind === "person" ? who.id : null;
  if (who.kind === "new") {
    const made = await tryAsViewer(async (q, viewer): Promise<{ id: string } | { taken: string }> => {
      if (who.email) {
        const same = await personWithEmail(q, viewer.firm.id, who.email);
        if (same) return { taken: same.name };
      }
      const r = await row<{ id: string }>(
        q,
        `insert into public.people (workspace_id, client_id, first_name, last_name, email, company)
         values ($1, null, $2, $3, $4, $5) returning id`,
        [viewer.firm.id, who.firstName, who.lastName || null, who.email || null, who.company || null],
      );
      return { id: r!.id };
    });
    if (made.error) {
      console.error("[spector] Could not create a party's person", made.error);
      return { ok: false, message: "Couldn't create the person. Try again." };
    }
    if ("taken" in made.data) return { ok: false, field: "email", message: `${made.data.taken} is already in People with this email. Search for them above.` };
    person = made.data.id;
  }

  const { data: step, error } = await tryAsViewer(async (q, viewer) => {
    const answer = await call<AddAnswer>(q, "public.add_matter_party(target => $1, party_role => $2::public.party_role, person => $3, client => $4, org => $5)", [
      matterId,
      role,
      person,
      who.kind === "client" ? who.id : null,
      who.kind === "organization" ? who.name : null,
    ]);
    return { answer, name: !answer.added && answer.reason === "taken" ? await nameOf(q, viewer.firm.id, who) : null };
  });
  if (error) {
    const words = viewOnlyWords(error);
    if (words) return { ok: false, message: words };
    console.error("[spector] Could not add a party", error);
    return { ok: false, message: "Couldn't add the party. Try again." };
  }
  const { answer } = step;
  if (answer.added) {
    refresh();
    return { ok: true, id: answer.id };
  }
  switch (answer.reason) {
    case "taken":
      return { ok: false, field: "role", message: `${step.name} is already ${AS[role]} on this matter.` };
    case "gone":
      return { ok: false, field: "who", message: who.kind === "client" ? "This client was deleted. Search again." : "This person was deleted. Search again." };
    case "missing":
      return { ok: false, message: MATTER_GONE };
    default:
      return { ok: false, message: "That can't be added. Check it and try again." };
  }
}

/** A party's name, for a refusal. */
async function partyName(q: Queryable, id: string): Promise<string> {
  const p = await row<{ name: string | null }>(
    q,
    `select coalesce(c.name, nullif(btrim(pe.first_name || coalesce(' ' || pe.last_name, '')), ''), mp.organization) as name
     from public.matter_parties mp
     left join public.clients c on c.id = mp.client_id
     left join public.people pe on pe.id = mp.person_id
     where mp.id = $1`,
    [id],
  );
  return p?.name ?? "They";
}

const Change = z.object({ id: z.uuid(), expected: Role, role: Role });

type ChangeAnswer = { changed: true; id: string } | { changed: false; reason: "missing" | "taken" } | { changed: false; reason: "changed"; role: PartyRole };

/** Changes a party's role, if it's still the one the person saw. The record reads again. */
export async function changePartyRole(input: { id: string; expected: PartyRole; role: PartyRole }): Promise<PartyDone> {
  const parsed = Change.safeParse(input);
  if (!parsed.success) return { ok: false, message: "That role can't be saved." };
  const { id, expected, role } = parsed.data;
  const { data, error } = await tryAsViewer(async (q) => {
    const answer = await call<ChangeAnswer>(q, "public.change_party_role(party => $1, expected => $2::public.party_role, wanted => $3::public.party_role)", [
      id,
      expected,
      role,
    ]);
    return { answer, name: !answer.changed && answer.reason === "taken" ? await partyName(q, id) : null };
  });
  if (error) {
    const words = viewOnlyWords(error);
    if (words) return { ok: false, message: words };
    console.error("[spector] Could not change a party's role", error);
    return { ok: false, message: "Couldn't change the role. Try again." };
  }
  const { answer, name } = data;
  if (answer.changed) {
    refresh();
    return { ok: true, id: answer.id };
  }
  if (answer.reason === "taken") return { ok: false, message: `${name} is already ${AS[role]} on this matter.` };
  refresh();
  return { ok: false, message: answer.reason === "changed" ? `Someone else made them ${AS[answer.role]} a moment ago. Yours wasn't saved.` : PARTY_GONE };
}

/** Takes a party off a matter: the database dates and signs it, and Undo puts it back. */
export async function removeParty(id: string): Promise<PartyDone> {
  if (!z.uuid().safeParse(id).success) return { ok: false, message: PARTY_GONE };
  const { data, error } = await tryAsViewer((q, viewer) =>
    rows<{ id: string }>(q, "update public.matter_parties set removed_at = now() where workspace_id = $1 and id = $2 and removed_at is null returning id", [
      viewer.firm.id,
      id,
    ]),
  );
  if (error) {
    const words = viewOnlyWords(error);
    if (words) return { ok: false, message: words };
    console.error("[spector] Could not take a party off a matter", error);
    return { ok: false, message: "Couldn't remove them. Try again." };
  }
  refresh();
  return data.length ? { ok: true, id } : { ok: false, message: PARTY_GONE };
}

/** Puts a party taken off a matter back on it, as it was. Done if it's already back. */
export async function restoreParty(id: string): Promise<PartyDone> {
  if (!z.uuid().safeParse(id).success) return { ok: false, message: MATTER_GONE };
  const { data, error } = await tryAsViewer((q, viewer) =>
    rows<{ id: string }>(q, "update public.matter_parties set removed_at = null where workspace_id = $1 and id = $2 returning id", [viewer.firm.id, id]),
  );
  if (error) {
    const words = viewOnlyWords(error);
    if (words) return { ok: false, message: words };
    console.error("[spector] Could not put a party back on a matter", error);
    return { ok: false, message: "Couldn't put them back. Try again." };
  }
  refresh();
  return data.length ? { ok: true, id } : { ok: false, message: MATTER_GONE };
}

/**
 * The number a client's next matter would take, from every matter of the firm the person can see, deleted ones too: a
 * deleted matter keeps its number until it's removed for good. Null when there's nothing to go by.
 */
export async function nextNumberFor(clientId: string): Promise<SuggestedNumber | null> {
  if (!z.uuid().safeParse(clientId).success) return null;
  const { data, error } = await tryAsViewer(async (q, viewer) => ({
    matters: await rows<NumberedMatter>(q, "select client_id as client, number from public.matters where workspace_id = $1 order by created_at, number", [viewer.firm.id]),
    // The year it is where the firm is: on New Year's Eve it's the next one in UTC already.
    year: Number(dayIn(new Date(), viewer.firm.timezone).slice(0, 4)),
  }));
  if (error) {
    console.error("[spector] Could not suggest a matter number", error);
    return null;
  }
  return suggestMatterNumber(clientId, data.matters, data.year);
}
