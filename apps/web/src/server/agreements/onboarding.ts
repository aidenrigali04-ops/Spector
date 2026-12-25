import "server-only";
import { yearDate, type RequirableProperty } from "@spector/core";
import type { ChecklistItem, TemplateCategory } from "@spector/core/agreements";
import type { Queryable } from "@spector/db";
import { unstable_rethrow } from "next/navigation";
import { docTime } from "@/server/docs/queries";
import { asViewer, call, pgCode, row, rows } from "@/server/sql";
import { administers } from "@/server/viewer";
import { canSend, type AgreementReader } from "./queries";

/*
 * Open the file after an engagement is signed (Agreements, slice 27). The database opens the onboarding as the
 * engagement completes (20261224012460_engagement_onboarding.sql); this reads it for the matter's record, the intake
 * queue and the firm's settings, as the signed-in member, so a wall hides it as it hides the agreement. Confirming
 * is the database's call too: these only ask.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type OnboardingStepKind = "conflicts" | "staff" | "task" | "stage";

export interface OnboardingStep {
  /** For staff, the member's own. */
  id: string;
  key: string;
  kind: OnboardingStepKind;
  title: string;
  /** Staff: who leads the matter or is on its team now, or who did when it opened. Task: whose it is. */
  person: string | null;
  /** A task's due date in the firm's time ("Dec 27"), when it has one. */
  due: string | null;
  /** Done: conflicts cleared and not on hold, staff or the move confirmed, or the task ticked off. */
  done: boolean;
  /** A task the matter already had under this key, linked rather than made. */
  linked: boolean;
}

export interface MatterOnboarding {
  id: string;
  status: "open" | "active";
  agreement: { id: string; title: string };
  matter: { id: string; name: string };
  /** The matter is still in intake, so confirming opens it; otherwise it only closes the checklist. */
  opens: boolean;
  /** Who confirms it as things stand: the firm's intake owner, or the matter's lead where they can't see it. */
  intakeOwner: string;
  /** The checklist's version (0: Spector's default, the firm has none that fits). */
  checklistVersion: number;
  /** Cleared, and not on hold. */
  conflictsCleared: boolean;
  /** Cleared, then a party joined: the conflicts reviewer decides before it opens. */
  conflictsOnHold: boolean;
  /** The reader is its intake owner, or one of the firm's owners and admins. */
  canConfirm: boolean;
  steps: OnboardingStep[];
}

export interface FollowUp {
  id: string;
  outcome: "declined" | "expired" | "voided";
  agreement: { id: string; title: string };
  /** Whose task it is to follow up, and by when. */
  person: string | null;
  due: string | null;
}

/** What a change comes back with: done, or why not, in words for the person who asked. */
export type OnboardingResult = { ok: true } | { ok: false; message: string };

/** What the matter's Open stage needs filled in before it moves there, and from where it moves. */
export interface OpeningNeeds {
  missing: RequirableProperty[];
  stage: { id: string; name: string };
  expected: string | null;
}
/** Opening the matter: done, refused, or asking for what its stage needs. */
export type OpeningResult = OnboardingResult | { ok: false; needs: OpeningNeeds };

export interface MatterOnboardings {
  onboardings: MatterOnboarding[];
  followUps: FollowUp[];
}

const EMPTY: MatterOnboardings = { onboardings: [], followUps: [] };

export async function matterOnboardingsOn(q: Queryable, reader: AgreementReader, matterId: string): Promise<MatterOnboardings> {
  if (!UUID.test(matterId)) return EMPTY;
  const list = await rows<{
    id: string;
    path: "onboarding" | "follow_up";
    status: "open" | "active" | "follow_up";
    outcome: "completed" | "declined" | "expired" | "voided";
    agreement_id: string;
    agreement_title: string;
    matter_name: string;
    owner_id: string | null;
    owner: string | null;
    checklist_version: number;
    conflicts_cleared: boolean;
    conflicts_on_hold: boolean;
    in_intake: boolean;
  }>(
    q,
    `select o.id, o.path, o.status, o.outcome, o.agreement_id, a.title as agreement_title, m.name as matter_name,
       w.id as owner_id, p.display_name as owner, o.checklist_version,
       m.conflicts_status = 'cleared' and not m.conflicts_on_hold as conflicts_cleared, m.conflicts_on_hold,
       m.status = 'intake' as in_intake
     from public.matter_onboardings o
     join public.agreements a on a.id = o.agreement_id
     join public.matters m on m.id = o.matter_id
     cross join lateral private.onboarding_owner(o.id) as w (id)
     left join public.profiles p on p.id = w.id
     -- A closed matter has nothing left to open; reopened, it has its checklist back.
     where o.workspace_id = $1 and o.matter_id = $2 and a.deleted_at is null and m.status <> 'closed'
     order by o.created_at desc`,
    [reader.firm.id, matterId],
  );
  if (!list.length) return EMPTY;
  const ids = list.map((o) => o.id);
  // Who's on the matter now, until it opens; who it opened with, after.
  const staff = await rows<{ onboarding_id: string; user_id: string; person: string | null; lead: boolean; on_team: boolean; confirmed: boolean }>(
    q,
    `select x.*, p.display_name as person
     from (
       select o.id as onboarding_id, s.user_id, s.lead, s.on_team, s.confirmed
       from public.matter_onboardings o cross join lateral private.onboarding_staff(o.id) s
       where o.id = any ($1::uuid[]) and o.status = 'open'
       union all
       select s.onboarding_id, s.user_id, s.key like 'staff-lead-%', true, true
       from public.matter_onboarding_steps s join public.matter_onboardings o on o.id = s.onboarding_id and o.status = 'active'
       where s.onboarding_id = any ($1::uuid[]) and s.kind = 'staff'
     ) x
     left join public.profiles p on p.id = x.user_id
     order by x.lead desc, person`,
    [ids],
  );
  const steps = await rows<{
    onboarding_id: string;
    id: string;
    key: string;
    kind: OnboardingStepKind;
    title: string;
    person: string | null;
    due_at: string | null;
    done: boolean;
    linked: boolean;
  }>(
    q,
    `select s.onboarding_id, s.id, s.key, s.kind, coalesce(t.title, s.title) as title, tp.display_name as person, t.due_at,
       case s.kind
         when 'conflicts' then m.conflicts_status = 'cleared' and not m.conflicts_on_hold
         when 'task' then t.completed_at is not null
         else s.confirmed_at is not null end as done,
       s.linked
     from public.matter_onboarding_steps s
     join public.matter_onboardings o on o.id = s.onboarding_id
     join public.matters m on m.id = o.matter_id
     left join public.tasks t on t.id = s.task_id and t.deleted_at is null
     left join public.profiles tp on tp.id = t.assignee_id
     -- A step whose task was deleted is nobody's to do any more.
     where s.onboarding_id = any ($1::uuid[]) and s.kind <> 'staff' and (s.kind <> 'task' or t.id is not null)
     order by s.position`,
    [ids],
  );
  const now = new Date();
  const dueOf = (at: string | null) => (at ? yearDate(new Date(at), now, reader.firm.timezone) : null);
  const admin = administers(reader.role);
  const stepsOf = (onboarding: string): OnboardingStep[] => {
    const own = steps
      .filter((s) => s.onboarding_id === onboarding)
      .map((s): OnboardingStep => ({ id: s.id, key: s.key, kind: s.kind, title: s.title, person: s.person, due: dueOf(s.due_at), done: s.done, linked: s.linked }));
    const people = staff
      .filter((s) => s.onboarding_id === onboarding)
      .map((s): OnboardingStep => ({
        id: s.user_id,
        key: `staff-${s.user_id}`,
        kind: "staff",
        title: s.lead ? (s.on_team ? "Lead on the matter" : "Lead on the matter, not on its team") : "On the matter's team",
        person: s.person,
        due: null,
        done: s.confirmed,
        linked: false,
      }));
    return [...own.filter((s) => s.kind === "conflicts"), ...people, ...own.filter((s) => s.kind !== "conflicts")];
  };
  return {
    onboardings: list
      .filter((o) => o.path === "onboarding" && o.status !== "follow_up")
      .map((o) => ({
        id: o.id,
        status: o.status as "open" | "active",
        agreement: { id: o.agreement_id, title: o.agreement_title },
        matter: { id: matterId, name: o.matter_name },
        opens: o.in_intake,
        intakeOwner: o.owner ?? "Someone at the firm",
        checklistVersion: o.checklist_version,
        conflictsCleared: o.conflicts_cleared,
        conflictsOnHold: o.conflicts_on_hold,
        canConfirm: admin || o.owner_id === reader.id,
        steps: stepsOf(o.id),
      })),
    followUps: list
      .filter((o) => o.path === "follow_up")
      .flatMap((o) => {
        // Shown until its task is done (or deleted).
        const task = steps.find((s) => s.onboarding_id === o.id && !s.done);
        if (!task) return [];
        return [
          {
            id: o.id,
            outcome: o.outcome as FollowUp["outcome"],
            agreement: { id: o.agreement_id, title: o.agreement_title },
            person: task.person,
            due: dueOf(task.due_at),
          },
        ];
      }),
  };
}

export interface QueuedEngagement {
  id: string;
  agreement: { id: string; title: string };
  /** Who wrote it, when that isn't the reader: they know which matter it's for. */
  writtenBy: string | null;
  /** When it was signed: the time today, the date before. */
  when: string;
  /** With what Create matter starts from. */
  client: { id: string; name: string; practiceArea: string | null; responsibleId: string | null };
  /** The client's matters a person can pick: those they can see that aren't closed, newest first. */
  matters: { id: string; number: string; name: string }[];
  /** Every matter number the client has used, deleted ones too, oldest first: a new one never repeats one. */
  numbers: string[];
}

/**
 * The intake queue: signed engagements with no matter yet, for the reader to file, oldest first. Filing one is for the
 * firm's lawyers and admins (private.onboarding_for_filing): owners and admins have them all, a lawyer those that are
 * theirs to confirm and those they wrote or sent, as they may be the only one who can see the matter it's for.
 */
export async function intakeQueueOn(q: Queryable, reader: AgreementReader): Promise<QueuedEngagement[]> {
  if (!canSend(reader.role)) return [];
  const list = await rows<{
    id: string;
    agreement_id: string;
    title: string;
    written_by: string | null;
    ended_at: string;
    client_id: string;
    client_name: string;
    practice_area: string | null;
    responsible_id: string | null;
    matters: { id: string; number: string; name: string }[];
    numbers: string[];
  }>(
    q,
    `select o.id, o.agreement_id, a.title, case when a.owner_id <> $3 then w.display_name end as written_by, o.ended_at,
       o.client_id, c.name as client_name, c.practice_area, c.responsible_id,
       coalesce((select json_agg(json_build_object('id', m.id, 'number', m.number, 'name', m.name) order by m.created_at desc)
                 from public.matters m where m.client_id = o.client_id and m.workspace_id = o.workspace_id
                   and m.deleted_at is null and m.status <> 'closed'), '[]') as matters,
       array(select m.number from public.matters m where m.client_id = o.client_id and m.workspace_id = o.workspace_id
             order by m.created_at, m.number) as numbers
     from public.matter_onboardings o
     join public.agreements a on a.id = o.agreement_id and a.deleted_at is null
     join public.clients c on c.id = o.client_id and c.deleted_at is null
     left join public.profiles w on w.id = a.owner_id
     where o.workspace_id = $1 and o.status = 'waiting'
       and ($2 or $3 in (a.owner_id, a.sent_by) or private.onboarding_owner(o.id) = $3)
     order by o.ended_at
     limit 50`,
    [reader.firm.id, administers(reader.role), reader.id],
  );
  const now = new Date();
  return list.map((o) => ({
    id: o.id,
    agreement: { id: o.agreement_id, title: o.title },
    writtenBy: o.written_by,
    when: docTime(new Date(o.ended_at), now, reader.firm.timezone),
    client: { id: o.client_id, name: o.client_name, practiceArea: o.practice_area, responsibleId: o.responsible_id },
    matters: o.matters,
    numbers: o.numbers,
  }));
}

/**
 * An engagement a person filed on its matter from the queue: its onboarding, for a reader who may take it off again.
 * Null for one written for its matter, which stays there.
 */
export async function filedEngagementOn(q: Queryable, reader: AgreementReader, agreementId: string): Promise<string | null> {
  if (!canSend(reader.role) || !UUID.test(agreementId)) return null;
  const filed = await row<{ id: string }>(
    q,
    "select id from public.matter_onboardings where workspace_id = $1 and agreement_id = $2 and filed_at is not null",
    [reader.firm.id, agreementId],
  );
  return filed?.id ?? null;
}

/**
 * A read that stands beside others on its page: it has its own transaction, and when it can't be made (the database
 * is a deploy behind the code, say) the rest of the page still shows.
 */
async function beside<T>(what: string, empty: T, read: (q: Queryable, reader: AgreementReader) => Promise<T>): Promise<T> {
  try {
    return await asViewer(read);
  } catch (err) {
    unstable_rethrow(err);
    // 42P01: the tables aren't there yet.
    if (pgCode(err) !== "42P01") console.error(`[spector] Couldn't read ${what}`, err);
    return empty;
  }
}

export const matterOnboardings = (matterId: string): Promise<MatterOnboardings> =>
  beside("a matter's onboarding", EMPTY, (q, reader) => matterOnboardingsOn(q, reader, matterId));
export const intakeQueue = (): Promise<QueuedEngagement[]> => beside("the intake queue", [], intakeQueueOn);
export const filedEngagement = (agreementId: string): Promise<string | null> =>
  beside<string | null>("how an engagement was filed", null, (q, reader) => filedEngagementOn(q, reader, agreementId));

export interface OnboardingChecklist {
  id: string;
  practiceArea: string | null;
  /** Deleted, it still opens for the letters already made from that template. */
  template: { id: string; name: string; deleted: boolean } | null;
  items: ChecklistItem[];
  version: number;
}

export interface OnboardingSettings {
  canEdit: boolean;
  intakeOwnerId: string | null;
  engagementCategories: TemplateCategory[];
  members: { id: string; name: string }[];
  templates: { id: string; name: string; category: TemplateCategory }[];
  checklists: OnboardingChecklist[];
  /** Spector's own steps, for an engagement no checklist of the firm's fits. */
  defaultItems: ChecklistItem[];
}

export async function onboardingSettingsOn(q: Queryable, reader: AgreementReader): Promise<OnboardingSettings> {
  const firm = reader.firm.id;
  const [settings, members, templates, checklists, defaultItems] = await Promise.all([
    row<{ intake_owner_id: string | null; engagement_categories: TemplateCategory[] }>(
      q,
      // Named, and still at the firm.
      `select wm.user_id as intake_owner_id, s.engagement_categories
       from public.onboarding_settings s
       left join public.workspace_members wm on wm.workspace_id = s.workspace_id and wm.user_id = s.intake_owner_id
       where s.workspace_id = $1`,
      [firm],
    ),
    rows<{ id: string; name: string }>(
      q,
      `select wm.user_id as id, coalesce(p.display_name, 'Unnamed member') as name
       from public.workspace_members wm left join public.profiles p on p.id = wm.user_id
       where wm.workspace_id = $1 order by 2`,
      [firm],
    ),
    rows<{ id: string; name: string; category: TemplateCategory }>(
      q,
      "select id, name, category from public.agreement_templates where workspace_id = $1 or workspace_id is null order by name",
      [firm],
    ),
    rows<{
      id: string;
      practice_area: string | null;
      template_id: string | null;
      template_name: string | null;
      template_deleted: boolean;
      items: ChecklistItem[];
      version: number;
    }>(
      q,
      `select c.id, c.practice_area, c.template_id, coalesce(t.name, c.template_name) as template_name,
         t.id is null as template_deleted, c.items, c.version
       from public.onboarding_checklists c left join public.agreement_templates t on t.id = c.template_id
       where c.workspace_id = $1
       order by c.practice_area nulls first, template_name nulls first`,
      [firm],
    ),
    call<ChecklistItem[]>(q, "private.onboarding_default_items()"),
  ]);
  return {
    canEdit: administers(reader.role),
    intakeOwnerId: settings?.intake_owner_id ?? null,
    engagementCategories: settings?.engagement_categories ?? ["engagement"],
    members,
    templates,
    checklists: checklists.map((c) => ({
      id: c.id,
      practiceArea: c.practice_area,
      template: c.template_id ? { id: c.template_id, name: c.template_name ?? "A template", deleted: c.template_deleted } : null,
      items: c.items,
      version: c.version,
    })),
    defaultItems,
  };
}

export const confirmStaffOn = (q: Queryable, onboardingId: string, memberId: string) =>
  q.query("select public.onboarding_confirm_staff($1, $2)", [onboardingId, memberId]);
/** `fillable`: the reader may set what's missing. */
export const activateOnboardingOn = (q: Queryable, onboardingId: string) =>
  call<{ opened: true } | ({ opened: false; fillable: boolean } & OpeningNeeds)>(q, "public.onboarding_activate($1)", [onboardingId]);
export const setOnboardingMatterOn = (q: Queryable, onboardingId: string, matterId: string) =>
  q.query("select public.onboarding_set_matter($1, $2)", [onboardingId, matterId]);
/** Off the matter they saw it on. Moved since, it stays where it is, and they're told. */
export const unfileOnboardingOn = (q: Queryable, onboardingId: string, matterId: string) =>
  q.query("select public.onboarding_unfile($1, $2)", [onboardingId, matterId]);

export async function saveOnboardingSettingsOn(
  q: Queryable,
  reader: AgreementReader,
  input: { intakeOwnerId: string | null; engagementCategories: string[] },
): Promise<void> {
  await q.query(
    `insert into public.onboarding_settings (workspace_id, intake_owner_id, engagement_categories) values ($1, $2, $3)
     on conflict (workspace_id) do update set intake_owner_id = excluded.intake_owner_id,
       engagement_categories = excluded.engagement_categories, updated_at = now(), updated_by = auth.uid()`,
    [reader.firm.id, input.intakeOwnerId, input.engagementCategories],
  );
}

export async function saveChecklistOn(
  q: Queryable,
  reader: AgreementReader,
  input: { id: string | null; practiceArea: string | null; templateId: string | null; items: ChecklistItem[] },
): Promise<string> {
  const items = JSON.stringify(input.items);
  if (input.id) {
    const saved = await row<{ id: string }>(
      q,
      `update public.onboarding_checklists set practice_area = $3, template_id = $4, items = $5::jsonb
       where id = $1 and workspace_id = $2 returning id`,
      [input.id, reader.firm.id, input.practiceArea, input.templateId, items],
    );
    if (!saved) throw Object.assign(new Error("That checklist isn't there any more."), { hint: "onboarding_checklist_not_found" });
    return saved.id;
  }
  const made = await row<{ id: string }>(
    q,
    `insert into public.onboarding_checklists (workspace_id, practice_area, template_id, items) values ($1, $2, $3, $4::jsonb) returning id`,
    [reader.firm.id, input.practiceArea, input.templateId, items],
  );
  return made!.id;
}

/** Row-level security refuses a delete by matching nothing, so nothing deleted is said, never taken for done. */
export async function deleteChecklistOn(q: Queryable, reader: AgreementReader, id: string): Promise<void> {
  const r = await q.query("delete from public.onboarding_checklists where id = $1 and workspace_id = $2", [id, reader.firm.id]);
  if (!r.affectedRows) throw Object.assign(new Error("That checklist isn't there any more, or isn't yours to delete."), { hint: "onboarding_checklist_not_found" });
}

/** What the person is told when the database refuses: its words where they were written for them. */
export function onboardingRefusal(err: unknown): string {
  const e = err as { hint?: unknown; code?: unknown; message?: unknown } | null;
  if (typeof e?.hint === "string" && e.hint.startsWith("onboarding_") && typeof e.message === "string") return e.message;
  if (e?.code === "42501") return "Only the intake owner or the firm's owners and admins can do that.";
  if (e?.code === "23505") return "The firm already has a checklist for that practice area and engagement type.";
  if (e?.code === "23514" && typeof e.message === "string" && /onboarding_items_valid|items/.test(e.message))
    return "Each item needs a title, an owner and a short key (lowercase letters, numbers and dashes), and keys can't repeat.";
  return "That didn't go through. Try again.";
}
