import "server-only";
import { PRACTICE_AREAS, type PracticeAreaId } from "@spector/core";
import { AREA_COVERS, draftOf, FORM_NAME_MAX, FORM_TEMPLATES, GENERAL_FORM, parseAnswers, parseForm, questionCount, rolesOf, type FormContent, type FormProblem } from "@spector/core/intake";
import type { Queryable } from "@spector/db";
import { unstable_rethrow } from "next/navigation";
import { firmDbFromEnv } from "@/lib/db";
import type { FirmBrand } from "@/components/portal/firm-page";
import { brandKit, isFirmWorkspace } from "./brand-kit";
import { profileAreas } from "./firm-profile";
import { isPortalAddress } from "./intake";
import type { MoreAnswers } from "./intake-answers";
import { asViewer, call, pgCode, row, rows } from "./sql";
import { administers } from "./viewer";

/*
 * A firm's own intake forms (Phase 3). Its owners and admins make them from a ready-made one or a blank one, and publish
 * them; the public page offers the live ones, and what someone answers is checked against the version they had open. A
 * firm with no live form has Spector's own, which asks what every form asks.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** 42P01 and 42703: the tables, or a column, aren't there yet. A merge is live before its migrations (20261228000320). */
const MISSING = new Set(["42P01", "42703"]);

const AREA_ID = new Map<string, PracticeAreaId>(PRACTICE_AREAS.map((a) => [a.label.toLowerCase(), a.id]));
const LABEL = new Map<PracticeAreaId, string>(PRACTICE_AREAS.map((a) => [a.id, a.label]));

/** Spector's own form: what every form asks, and nothing else. */
const PLAIN: FormContent = { ask: GENERAL_FORM.ask, questions: [] };
/** What it's called beside the firm's own, one of which may be a General form it hasn't published. */
const SHORT_FORM = "Spector's short form";

// ───────────────────────────── the firm's side ─────────────────────────────

export interface FirmForm {
  id: string;
  name: string;
  practiceArea: string | null;
  /** What someone gets who picks "Something else". */
  general: boolean;
  live: boolean;
  /** Live, with changes nobody outside sees yet. */
  changed: boolean;
  questions: number;
  /** How many inquiries the reader can see that answered it, and when the last came. */
  answers: number;
  lastAnswer: string | null;
}

export interface FirmForms {
  forms: FirmForm[];
  /** The firm's own General form, or none: people who pick "Something else" get Spector's. */
  hasGeneral: boolean;
  /** Where the form is, once the brand is published. */
  address: string | null;
  /** Owners and admins make and change forms. */
  canEdit: boolean;
  /** False in a personal workspace, which has no brand and so no forms. */
  isFirm: boolean;
  /** The firm's practice areas with a ready-made form and none of its own. */
  offers: { area: PracticeAreaId; name: string }[];
}

interface FormRow {
  id: string;
  name: string;
  practice_area: string | null;
  general: boolean;
  draft: FormContent;
  live: boolean;
  changed: boolean;
  answers: number;
  last_answer: string | null;
}

const FORMS = `select f.id, f.name, f.practice_area, f.general, f.draft, f.live_id is not null as live,
    coalesce(v.content <> f.draft or v.name <> f.name, false) as changed, coalesce(a.n, 0)::int as answers, to_jsonb(a.last) #>> '{}' as last_answer
  from public.intake_forms f
  left join public.intake_form_versions v on v.id = f.live_id
  left join lateral (
    select count(*) as n, max(i.created_at) as last
    from public.intake_inquiries i join public.intake_form_versions x on x.id = i.form_version_id
    where x.form_id = f.id
  ) a on true
  where f.workspace_id = $1 and f.deleted_at is null
  order by f.general desc, lower(f.name)`;

export async function firmForms(): Promise<FirmForms> {
  const [{ list, address, canEdit, isFirm }, areas] = await Promise.all([
    asViewer(async (q, viewer) => ({
      list: await rows<FormRow>(q, FORMS, [viewer.firm.id]),
      address: (await row<{ portal_address: string }>(q, "select portal_address from public.brand_kits where workspace_id = $1 and stage = 'published'", [viewer.firm.id]))?.portal_address ?? null,
      canEdit: administers(viewer.role),
      isFirm: await isFirmWorkspace(q, viewer.firm.id),
    })),
    profileAreas(),
  ]);
  const has = new Set(list.map((f) => f.practice_area?.toLowerCase()));
  return {
    forms: list.map((f) => ({
      id: f.id,
      name: f.name,
      practiceArea: f.practice_area,
      general: f.general,
      live: f.live,
      changed: f.changed,
      questions: questionCount(f.draft),
      answers: f.answers,
      lastAnswer: f.last_answer,
    })),
    hasGeneral: list.some((f) => f.general),
    address,
    canEdit,
    isFirm,
    offers: canEdit && isFirm ? areas.filter((a) => !has.has(LABEL.get(a)!.toLowerCase())).map((area) => ({ area, name: LABEL.get(area)! })) : [],
  };
}

/** One form as its page shows it. */
export interface FormToEdit {
  id: string;
  name: string;
  general: boolean;
  draft: FormContent;
  live: boolean;
  changed: boolean;
  publishedAt: string | null;
  /** How many inquiries the reader can see that answered it. */
  answers: number;
  /** When it was last saved, to the microsecond: a save or a publish says what it saw. */
  seen: string;
  canEdit: boolean;
  address: string | null;
}

/** Null for a form that isn't there, or isn't this firm's. */
export async function formToEdit(id: string): Promise<FormToEdit | null> {
  if (!UUID.test(id)) return null;
  return asViewer(async (q, viewer) => {
    const f = await row<Omit<FormToEdit, "canEdit" | "publishedAt"> & { published_at: string | null }>(
      q,
      `select f.id, f.name, f.general, f.draft, f.live_id is not null as live, coalesce(v.content <> f.draft or v.name <> f.name, false) as changed,
              to_jsonb(v.published_at) #>> '{}' as published_at, to_jsonb(f.updated_at) #>> '{}' as seen,
              (select count(*)::int from public.intake_inquiries i join public.intake_form_versions x on x.id = i.form_version_id where x.form_id = f.id) as answers,
              (select k.portal_address from public.brand_kits k where k.workspace_id = f.workspace_id and k.stage = 'published') as address
       from public.intake_forms f left join public.intake_form_versions v on v.id = f.live_id
       where f.id = $1 and f.workspace_id = $2 and f.deleted_at is null`,
      [id, viewer.firm.id],
    );
    if (!f) return null;
    const { published_at, ...form } = f;
    return { ...form, publishedAt: published_at, canEdit: administers(viewer.role) };
  });
}

/** The brand a form is looked over in: the published one, or what the firm has so far. */
export async function formBrand(): Promise<FirmBrand> {
  const { published, draft, firmName } = await brandKit();
  const kit = published ?? draft;
  return { firm: firmName, color: kit.color, font: kit.font, footer: "", privacy_url: null, logo: null };
}

/** `problems`: what's unfinished, by question. `field`: it's about the form's name. `changed`: someone else saved it since. */
export type FormResult<T = object> = ({ ok: true } & T) | { ok: false; message: string; problems?: FormProblem[]; field?: "name"; changed?: true };

/** The database's refusals are written for people; the rest is logged and said plainly. */
function refusal(err: unknown, doing: string): { ok: false; message: string; field?: "name"; changed?: true } {
  unstable_rethrow(err);
  const e = err as { hint?: unknown; message?: unknown } | null;
  if (typeof e?.hint === "string" && e.hint.startsWith("form_") && typeof e.message === "string") return { ok: false, message: e.message, ...(e.hint === "form_changed" ? { changed: true as const } : null) };
  if (pgCode(err) === "42501") return { ok: false, message: "An owner or an admin changes the firm's forms." };
  if (pgCode(err) === "23505") return { ok: false, message: "Your firm has a form with that name. Choose another.", field: "name" };
  console.error(`[spector] Couldn't ${doing} an intake form`, err);
  return { ok: false, message: "That didn't work. Try again." };
}

/** The first name nobody has: "Family law", then "Family law 2". */
function freeName(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) {
    const name = `${base.slice(0, FORM_NAME_MAX - 4).trimEnd()} ${n}`;
    if (!taken.has(name.toLowerCase())) return name;
  }
}

interface NewForm extends FormContent {
  name: string;
  practiceArea: string | null;
  general?: boolean;
}

/** Makes drafts, all or none, and gives their ids in order. */
async function make(q: Queryable, firm: string, list: NewForm[]): Promise<string[]> {
  const taken = new Set((await rows<{ name: string }>(q, "select lower(name) as name from public.intake_forms where workspace_id = $1 and deleted_at is null", [firm])).map((f) => f.name));
  const ids: string[] = [];
  for (const form of list) {
    const name = freeName(form.name, taken);
    taken.add(name.toLowerCase());
    const made = await row<{ id: string }>(q, "insert into public.intake_forms (workspace_id, name, practice_area, general, draft) values ($1, $2, $3, $4, $5) returning id", [
      firm,
      name,
      form.practiceArea,
      form.general ?? false,
      JSON.stringify({ ask: form.ask, questions: form.questions }),
    ]);
    ids.push(made!.id);
  }
  return ids;
}

/** `from`: practice areas, "general" or "blank". Each becomes a draft of the firm's own. */
export async function makeForms(from: readonly unknown[]): Promise<FormResult<{ ids: string[] }>> {
  const list = from.slice(0, FORM_TEMPLATES.length).map((f): NewForm | null => {
    if (f === "blank") return { name: "New form", practiceArea: null, ...PLAIN };
    if (f === "general") return { name: GENERAL_FORM.name, practiceArea: null, general: true, ask: GENERAL_FORM.ask, questions: GENERAL_FORM.questions };
    const t = FORM_TEMPLATES.find((x) => x.area !== null && x.area === f);
    return t ? { name: t.name, practiceArea: LABEL.get(t.area!)!, ask: t.ask, questions: t.questions } : null;
  });
  if (!list.length || list.includes(null)) return { ok: false, message: "That ready-made form isn't there any more. Reload the page." };
  try {
    return { ok: true, ids: await asViewer((q, viewer) => make(q, viewer.firm.id, list as NewForm[])) };
  } catch (err) {
    return refusal(err, "make");
  }
}

/** A copy of one, as a draft. */
export async function copyForm(id: string): Promise<FormResult<{ ids: string[] }>> {
  if (!UUID.test(id)) return { ok: false, message: "That form isn't there any more." };
  try {
    const ids = await asViewer(async (q, viewer) => {
      const f = await row<{ name: string; draft: FormContent }>(q, "select name, draft from public.intake_forms where id = $1 and workspace_id = $2 and deleted_at is null", [id, viewer.firm.id]);
      return f ? make(q, viewer.firm.id, [{ name: f.name, practiceArea: null, ...f.draft }]) : null;
    });
    return ids ? { ok: true, ids } : { ok: false, message: "That form isn't there any more." };
  } catch (err) {
    return refusal(err, "copy");
  }
}

const SAVED_SINCE = { ok: false, message: "Someone else changed this form. Reload it to see what's there now.", changed: true } as const;

/** Keeps a form as it's being written, over what this page last saw kept. `seen`: when it's now kept as of. */
export async function saveForm(id: string, seen: string, raw: unknown): Promise<FormResult<{ seen: string }>> {
  const sent = (raw && typeof raw === "object" ? raw : {}) as { name?: unknown; draft?: unknown };
  const name = typeof sent.name === "string" ? sent.name.replace(/\s+/g, " ").trim() : "";
  const draft = draftOf(sent.draft);
  if (!UUID.test(id) || !draft) return { ok: false, message: "That couldn't be saved. Reload the page and try again." };
  if (!name || [...name].length > FORM_NAME_MAX) return { ok: false, message: name ? `Keep the name to ${FORM_NAME_MAX} characters.` : "Give the form a name.", field: "name" };
  try {
    return await asViewer(async (q, viewer): Promise<FormResult<{ seen: string }>> => {
      if (!administers(viewer.role)) return { ok: false, message: "An owner or an admin changes the firm's forms." };
      const kept = await row<{ seen: string }>(
        q,
        `update public.intake_forms set name = $3, draft = $4 where id = $1 and workspace_id = $5 and deleted_at is null and updated_at = $2::timestamptz
         returning to_jsonb(updated_at) #>> '{}' as seen`,
        [id, seen, name, JSON.stringify(draft), viewer.firm.id],
      );
      if (kept) return { ok: true, seen: kept.seen };
      const there = await row(q, "select 1 from public.intake_forms where id = $1 and workspace_id = $2 and deleted_at is null", [id, viewer.firm.id]);
      return there ? SAVED_SINCE : { ok: false, message: "That form isn't there any more." };
    });
  } catch (err) {
    return refusal(err, "save");
  }
}

/** Publishes what the page last saw saved, tidied. What's wrong with it is said on its questions. */
export async function publishForm(id: string, seen: string): Promise<FormResult<{ seen: string }>> {
  if (!UUID.test(id)) return { ok: false, message: "That form isn't there any more." };
  try {
    return await asViewer(async (q): Promise<FormResult<{ seen: string }>> => {
      const f = await row<{ draft: unknown }>(q, "select draft from public.intake_forms where id = $1 and deleted_at is null", [id]);
      const checked = f ? parseForm(f.draft) : null;
      if (checked && !checked.ok) return { ok: false, message: "Finish what's marked, then publish.", problems: checked.problems };
      const tidy = checked
        ? await row<{ seen: string }>(q, "update public.intake_forms set draft = $3 where id = $1 and deleted_at is null and updated_at = $2::timestamptz returning to_jsonb(updated_at) #>> '{}' as seen", [
            id,
            seen,
            JSON.stringify(checked.form),
          ])
        : null;
      // Without it (someone else saved it, or it isn't theirs to change), the database says why.
      await call(q, "public.publish_intake_form($1, $2)", [id, tidy?.seen ?? seen]);
      return { ok: true, seen: tidy?.seen ?? seen };
    });
  } catch (err) {
    return refusal(err, "publish");
  }
}

async function change(id: string, sql: string, doing: string): Promise<FormResult> {
  if (!UUID.test(id)) return { ok: false, message: "That form isn't there any more." };
  try {
    await asViewer((q) => q.query(sql, [id]));
    return { ok: true };
  } catch (err) {
    return refusal(err, doing);
  }
}
export const turnOffForm = (id: string) => change(id, "select public.unpublish_intake_form($1)", "turn off");
export const deleteForm = (id: string) => change(id, "select public.delete_intake_form($1)", "delete");

/** A form a client can be sent: Spector's own has no id. */
export interface FormChoice {
  id: string | null;
  name: string;
  practiceArea: string | null;
}

/** What there is to send a client, the general one last. A firm with no live form has none to choose: Spector's own goes. */
export async function formChoices(): Promise<FormChoice[]> {
  try {
    const live = await asViewer((q, viewer) =>
      rows<FormChoice & { general: boolean }>(
        q,
        `select f.id, v.name, f.practice_area as "practiceArea", f.general from public.intake_forms f join public.intake_form_versions v on v.id = f.live_id
         where f.workspace_id = $1 order by f.general, lower(v.name)`,
        [viewer.firm.id],
      ),
    );
    const choices: FormChoice[] = live.map(({ id, name, practiceArea }) => ({ id, name, practiceArea }));
    return live.length && !live.some((f) => f.general) ? [...choices, { id: null, name: SHORT_FORM, practiceArea: null }] : choices;
  } catch (err) {
    unstable_rethrow(err);
    // A client is still added, and sent Spector's own form, without them.
    if (!MISSING.has(pgCode(err) ?? "")) console.error("[spector] Couldn't read the firm's live forms", err);
    return [];
  }
}

// ───────────────────────────── the public side ─────────────────────────────

/** A form as someone outside the firm gets it. */
export interface PublicForm extends FormContent {
  /** The version published, which what they send names. */
  version: string;
  /** The firm's form, which a link it sent names. */
  id: string;
  name: string;
  /** What it covers, in everyday words; null for one of the firm's own. */
  covers: string | null;
  general: boolean;
}

async function asServer<T>(fn: (q: Queryable) => Promise<T>): Promise<T> {
  const db = await firmDbFromEnv();
  if (!db) throw new Error("There is no firm database (set SPECTOR_DATABASE_URL).");
  return db.asServer(fn);
}

/** The forms at a portal address, the general one last: none for a firm with Spector's own. */
export async function formsAt(address: string): Promise<PublicForm[]> {
  if (!isPortalAddress(address)) return [];
  try {
    const live = await asServer((q) =>
      rows<{ version: string; id: string; name: string; practice_area: string | null; general: boolean; content: FormContent }>(
        q,
        `select v.id as version, f.id, v.name, f.practice_area, f.general, v.content
         from public.intake_forms f join public.intake_form_versions v on v.id = f.live_id
         where f.workspace_id = private.intake_firm($1) order by f.general, lower(v.name)`,
        [address],
      ),
    );
    return live.map(({ practice_area, content, ...f }) => {
      const area = practice_area ? AREA_ID.get(practice_area.toLowerCase()) : undefined;
      return { ...f, ...content, covers: area ? AREA_COVERS[area] : null };
    });
  } catch (err) {
    // What every form asks is asked without them.
    if (!MISSING.has(pgCode(err) ?? "")) console.error("[spector] A firm's intake forms couldn't be read", err);
    return [];
  }
}

/**
 * What someone answered beyond what every form asks, checked against the version they had open, whatever the firm has
 * published since. Null when an answer it needs is missing, or it isn't one of this firm's.
 */
export async function moreAnswers(address: string, raw: unknown, names: readonly string[]): Promise<MoreAnswers | null> {
  const sent = (raw && typeof raw === "object" ? raw : {}) as { version?: unknown; answers?: unknown; others?: unknown };
  const roles = rolesOf(sent.others, names);
  if (sent.version === null || sent.version === undefined) return { version: null, answers: [], roles };
  const version = String(sent.version);
  if (!UUID.test(version) || !isPortalAddress(address)) return null;
  const found = await asServer((q) =>
    row<{ content: FormContent }>(q, "select content from public.intake_form_versions where id = $1 and workspace_id = private.intake_firm($2)", [version, address]),
  );
  const checked = found ? parseAnswers(found.content.questions, sent.answers) : null;
  return checked?.ok ? { version, answers: checked.answers, roles } : null;
}
