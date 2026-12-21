import "server-only";
import { canManageFirm } from "@spector/core";
import type { Queryable } from "@spector/db";
import { row, rows } from "@/server/sql";
import type { AgreementReader } from "./queries";

/*
 * Open the file after an engagement is signed (Agreements, slice 27). The database opens the onboarding as the
 * engagement completes (20261224004027_engagement_onboarding.sql); this reads it for the matter's record, the intake
 * queue and the firm's settings, as the signed-in member, so a wall hides it as it hides the agreement. Confirming
 * is the database's call too: these only ask.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type OnboardingStepKind = "conflicts" | "staff" | "task" | "stage";

export interface OnboardingStep {
  id: string;
  key: string;
  kind: OnboardingStepKind;
  title: string;
  /** Staff: who. Task: whose it is. */
  person: string | null;
  /** A task's due date (ISO), when it has one. */
  dueAt: string | null;
  /** Done: conflicts cleared, staff or the move confirmed, or the task ticked off. */
  done: boolean;
  /** A task the matter already had under this key, linked rather than made. */
  linked: boolean;
}

export interface MatterOnboarding {
  id: string;
  status: "open" | "active";
  agreement: { id: string; title: string };
  intakeOwner: string;
  /** The checklist's version (0: Spector's default, the firm has none that fits). */
  checklistVersion: number;
  conflictsCleared: boolean;
  /** The reader is its intake owner, or one of the firm's owners and admins. */
  canConfirm: boolean;
  steps: OnboardingStep[];
}

export interface FollowUp {
  id: string;
  outcome: "declined" | "expired" | "voided";
  agreement: { id: string; title: string };
}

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
    intake_owner_id: string;
    intake_owner: string | null;
    checklist_version: number;
    conflicts_cleared: boolean;
  }>(
    q,
    `select o.id, o.path, o.status, o.outcome, o.agreement_id, a.title as agreement_title, o.intake_owner_id,
       p.display_name as intake_owner, o.checklist_version, m.conflicts_status = 'cleared' as conflicts_cleared
     from public.matter_onboardings o
     join public.agreements a on a.id = o.agreement_id
     join public.matters m on m.id = o.matter_id
     left join public.profiles p on p.id = o.intake_owner_id
     where o.workspace_id = $1 and o.matter_id = $2 and a.deleted_at is null
     order by o.created_at desc`,
    [reader.firm.id, matterId],
  );
  if (!list.length) return EMPTY;
  const ids = list.filter((o) => o.path === "onboarding").map((o) => o.id);
  const steps = ids.length
    ? await rows<{
        onboarding_id: string;
        id: string;
        key: string;
        kind: OnboardingStepKind;
        title: string;
        person: string | null;
        due_at: string | Date | null;
        done: boolean;
        linked: boolean;
      }>(
        q,
        `select s.onboarding_id, s.id, s.key, s.kind, coalesce(t.title, s.title) as title,
           coalesce(sp.display_name, tp.display_name) as person, t.due_at,
           case s.kind
             when 'conflicts' then m.conflicts_status = 'cleared'
             when 'task' then t.completed_at is not null
             else s.confirmed_at is not null end as done,
           s.linked
         from public.matter_onboarding_steps s
         join public.matter_onboardings o on o.id = s.onboarding_id
         join public.matters m on m.id = o.matter_id
         left join public.tasks t on t.id = s.task_id and t.deleted_at is null
         left join public.profiles sp on sp.id = s.user_id
         left join public.profiles tp on tp.id = t.assignee_id
         where s.onboarding_id = any ($1::uuid[])
         order by s.position`,
        [ids],
      )
    : [];
  const admin = canManageFirm(reader.role);
  return {
    onboardings: list
      .filter((o) => o.path === "onboarding" && o.status !== "follow_up")
      .map((o) => ({
        id: o.id,
        status: o.status as "open" | "active",
        agreement: { id: o.agreement_id, title: o.agreement_title },
        intakeOwner: o.intake_owner ?? "Someone at the firm",
        checklistVersion: o.checklist_version,
        conflictsCleared: o.conflicts_cleared,
        canConfirm: admin || o.intake_owner_id === reader.id,
        steps: steps
          .filter((s) => s.onboarding_id === o.id)
          .map((s) => ({
            id: s.id,
            key: s.key,
            kind: s.kind,
            title: s.title,
            person: s.person,
            dueAt: s.due_at ? new Date(s.due_at).toISOString() : null,
            done: s.done,
            linked: s.linked,
          })),
      })),
    followUps: list
      .filter((o) => o.path === "follow_up")
      .map((o) => ({ id: o.id, outcome: o.outcome as FollowUp["outcome"], agreement: { id: o.agreement_id, title: o.agreement_title } })),
  };
}

export interface QueuedEngagement {
  id: string;
  agreement: { id: string; title: string; completedAt: string };
  client: { id: string; name: string };
  /** The client's matters a person can pick, newest first. */
  matters: { id: string; number: string; name: string }[];
  canConfirm: boolean;
}

/** The intake queue: signed engagements with no matter yet, oldest first. */
export async function intakeQueueOn(q: Queryable, reader: AgreementReader): Promise<QueuedEngagement[]> {
  const list = await rows<{
    id: string;
    agreement_id: string;
    title: string;
    ended_at: string | Date;
    client_id: string;
    client_name: string;
    intake_owner_id: string;
    matters: { id: string; number: string; name: string }[];
  }>(
    q,
    `select o.id, o.agreement_id, a.title, o.ended_at, o.client_id, c.name as client_name, o.intake_owner_id,
       coalesce((select json_agg(json_build_object('id', m.id, 'number', m.number, 'name', m.name) order by m.created_at desc)
                 from public.matters m where m.client_id = o.client_id and m.workspace_id = o.workspace_id and m.deleted_at is null), '[]') as matters
     from public.matter_onboardings o
     join public.agreements a on a.id = o.agreement_id and a.deleted_at is null
     join public.clients c on c.id = o.client_id and c.deleted_at is null
     where o.workspace_id = $1 and o.status = 'waiting'
     order by o.ended_at
     limit 50`,
    [reader.firm.id],
  );
  const admin = canManageFirm(reader.role);
  return list.map((o) => ({
    id: o.id,
    agreement: { id: o.agreement_id, title: o.title, completedAt: new Date(o.ended_at).toISOString() },
    client: { id: o.client_id, name: o.client_name },
    matters: o.matters,
    canConfirm: admin || o.intake_owner_id === reader.id,
  }));
}

export type OnboardingOwner = "intake" | "lead" | "sender";

export interface ChecklistItem {
  key: string;
  title: string;
  owner: OnboardingOwner;
  due_days: number | null;
}

export interface OnboardingChecklist {
  id: string;
  practiceArea: string | null;
  template: { id: string; name: string } | null;
  items: ChecklistItem[];
  version: number;
}

export interface OnboardingSettings {
  canEdit: boolean;
  intakeOwnerId: string | null;
  engagementCategories: string[];
  members: { id: string; name: string }[];
  templates: { id: string; name: string; category: string }[];
  checklists: OnboardingChecklist[];
}

export async function onboardingSettingsOn(q: Queryable, reader: AgreementReader): Promise<OnboardingSettings> {
  const firm = reader.firm.id;
  const [settings, members, templates, checklists] = await Promise.all([
    row<{ intake_owner_id: string | null; engagement_categories: string[] }>(
      q,
      "select intake_owner_id, engagement_categories from public.onboarding_settings where workspace_id = $1",
      [firm],
    ),
    rows<{ id: string; name: string }>(
      q,
      `select wm.user_id as id, coalesce(p.display_name, 'Unnamed member') as name
       from public.workspace_members wm left join public.profiles p on p.id = wm.user_id
       where wm.workspace_id = $1 order by 2`,
      [firm],
    ),
    rows<{ id: string; name: string; category: string }>(
      q,
      "select id, name, category from public.agreement_templates where workspace_id = $1 or workspace_id is null order by name",
      [firm],
    ),
    rows<{ id: string; practice_area: string | null; template_id: string | null; template_name: string | null; items: ChecklistItem[]; version: number }>(
      q,
      `select c.id, c.practice_area, c.template_id, t.name as template_name, c.items, c.version
       from public.onboarding_checklists c left join public.agreement_templates t on t.id = c.template_id
       where c.workspace_id = $1
       order by c.practice_area nulls first, t.name nulls first`,
      [firm],
    ),
  ]);
  return {
    canEdit: canManageFirm(reader.role),
    intakeOwnerId: settings?.intake_owner_id ?? null,
    engagementCategories: settings?.engagement_categories ?? ["engagement"],
    members,
    templates,
    checklists: checklists.map((c) => ({
      id: c.id,
      practiceArea: c.practice_area,
      template: c.template_id ? { id: c.template_id, name: c.template_name ?? "A template" } : null,
      items: c.items,
      version: c.version,
    })),
  };
}

export const confirmStaffOn = (q: Queryable, stepId: string) => q.query("select public.onboarding_confirm_staff($1)", [stepId]);
export const activateOnboardingOn = (q: Queryable, onboardingId: string) => q.query("select public.onboarding_activate($1)", [onboardingId]);
export const setOnboardingMatterOn = (q: Queryable, onboardingId: string, matterId: string) =>
  q.query("select public.onboarding_set_matter($1, $2)", [onboardingId, matterId]);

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

export const deleteChecklistOn = (q: Queryable, reader: AgreementReader, id: string) =>
  q.query("delete from public.onboarding_checklists where id = $1 and workspace_id = $2", [id, reader.firm.id]);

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
