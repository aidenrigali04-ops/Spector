import { seedLocalAgreements } from "./seed-agreements";
import { seedLocalDirectory } from "./seed-directory";
import { seedLocalInvoices } from "./seed-invoices";
import { seedLocalRetainers } from "./seed-retainers";
import { seedLocalTime } from "./seed-time";
import { localEvents } from "./seed-events";
import { seedLocalMessages } from "./seed-messages";
import { SEED } from "./seed-ids";
import type { FirmRole, SpectorDb } from "./types";

export { SEED };

export interface SeedPerson {
  userId: string;
  name: string;
  email: string;
  role: FirmRole;
}

/** The firm's people, in the order "Sign in as" lists them. */
export const SEED_PEOPLE: readonly SeedPerson[] = [
  { userId: SEED.people.dana, name: "Dana Okafor", email: "dana@example.com", role: "owner" },
  { userId: SEED.people.sam, name: "Sam Reyes", email: "sam@example.com", role: "attorney" },
  { userId: SEED.people.priya, name: "Priya Natarajan", email: "priya@example.com", role: "paralegal" },
];

export function isSeedPerson(userId: string): boolean {
  return SEED_PEOPLE.some((p) => p.userId === userId);
}

interface SeedMatter {
  id: string;
  clientId: string;
  /** Given, so it stays what it is whatever year the seed runs in: left to the database, it starts with that year. */
  number: string;
  name: string;
  access: "open" | "team" | "walled";
  /** The first is the lead (the matter's creator); the rest are members. */
  team: string[];
}

const { dana, sam, priya } = SEED.people;

/** Clients and matters. Priya is walled off from Ridgeway. */
const SEED_CLIENTS = [
  { id: SEED.clients.bellhaven, name: "Bellhaven Marine Supply Inc.", kind: "organization" },
  { id: SEED.clients.ridgeway, name: "Ridgeway Holdings LLC", kind: "organization" },
] as const;

const SEED_MATTERS: SeedMatter[] = [
  { id: SEED.matters.contractDispute, clientId: SEED.clients.bellhaven, number: "2026-0001", name: "Bellhaven contract dispute", access: "open", team: [dana, sam] },
  { id: SEED.matters.leaseRenewal, clientId: SEED.clients.bellhaven, number: "2026-0002", name: "Bellhaven lease renewal", access: "team", team: [dana, priya] },
  { id: SEED.matters.ridgewayAcquisition, clientId: SEED.clients.ridgeway, number: "2026-0003", name: "Ridgeway acquisition review", access: "walled", team: [dana, sam] },
];

/**
 * Seeds the firm, once: each part (people, clients and matters, then documents) is skipped when its first row already
 * exists, so a restart never re-adds what someone changed. Runs as the server; the audit trail names the
 * firm's owner as the author.
 */
export async function seedLocalFirm(db: SpectorDb): Promise<void> {
  await seedPeople(db);
  await seedClientsAndMatters(db);
  // Sample documents must never stop a database from opening: a person may have removed a member or a client since.
  try {
    await seedLocalDocs(db);
  } catch (err) {
    console.warn("[spector] The sample documents were not added", err);
  }
  try {
    await seedLocalEvents(db);
  } catch (err) {
    console.warn("[spector] The sample calendar was not added", err);
  }
  try {
    await seedLocalAgreements(db);
  } catch (err) {
    console.warn("[spector] The sample agreements were not added", err);
  }
  try {
    await seedLocalInvoices(db);
  } catch (err) {
    console.warn("[spector] The sample invoices were not added", err);
  }
  try {
    await seedLocalRetainers(db);
  } catch (err) {
    console.warn("[spector] The sample retainer requests were not added", err);
  }
  try {
    await seedLocalTime(db);
  } catch (err) {
    console.warn("[spector] The sample time and expenses were not added", err);
  }
  try {
    await seedLocalDirectory(db);
  } catch (err) {
    console.warn("[spector] The sample directory was not added", err);
  }
  try {
    await seedLocalMessages(db);
  } catch (err) {
    console.warn("[spector] The sample messages were not added", err);
  }
}

async function seedClientsAndMatters(db: SpectorDb): Promise<void> {
  await db.asServer(async (q) => {
    const first = await q.query("select 1 from public.clients where id = $1", [SEED_CLIENTS[0].id]);
    if (first.rows.length > 0) return;
    for (const c of SEED_CLIENTS) {
      await q.query("insert into public.clients (id, workspace_id, name, kind, created_by) values ($1, $2, $3, $4, $5)", [
        c.id,
        SEED.firmId,
        c.name,
        c.kind,
        dana,
      ]);
    }
    for (const m of SEED_MATTERS) {
      const [lead, ...members] = m.team;
      // The lead trigger puts the creator on the team as lead.
      await q.query(
        "insert into public.matters (id, workspace_id, client_id, number, name, access, created_by) values ($1, $2, $3, $4, $5, $6, $7)",
        [m.id, SEED.firmId, m.clientId, m.number, m.name, m.access, lead],
      );
      for (const userId of members) {
        await q.query("insert into public.matter_team (matter_id, user_id, role, added_by) values ($1, $2, 'member', $3)", [
          m.id,
          userId,
          lead,
        ]);
      }
    }
  });
}

interface SeedDoc {
  id: string;
  clientId: string;
  matterId: string | null;
  owner: string;
  updatedBy: string;
  /** How long ago it was last changed, so the recents fall under Today, Yesterday, Previous 7 days... */
  hoursAgo: number;
  /** A heading, then its paragraphs. */
  title: string;
  paragraphs: string[];
}

/** Docs: a few documents on Bellhaven, and one on the walled Ridgeway acquisition, which Priya doesn't see. */
const SEED_DOCS: SeedDoc[] = [
  {
    id: "5eed0000-0000-4000-8000-0000000d0c01",
    clientId: SEED.clients.bellhaven,
    matterId: SEED.matters.contractDispute,
    owner: dana,
    updatedBy: sam,
    hoursAgo: 2,
    title: "Demand letter to Coastline Freight",
    paragraphs: [
      "We represent Bellhaven Marine Supply Inc. in its dispute with Coastline Freight Co. over the March supply agreement.",
      "Coastline has not delivered the second and third shipments due under section 4. Bellhaven demands delivery, or a refund of the deposit, within 14 days of this letter.",
    ],
  },
  {
    id: "5eed0000-0000-4000-8000-0000000d0c02",
    clientId: SEED.clients.bellhaven,
    matterId: SEED.matters.contractDispute,
    owner: sam,
    updatedBy: sam,
    hoursAgo: 26,
    title: "Research memo: notice and cure",
    paragraphs: [
      "Question: whether Bellhaven had to give Coastline written notice and a chance to cure before ending the agreement.",
      "Short answer: yes. Section 11 requires 10 days' written notice; the March emails likely satisfy it.",
    ],
  },
  {
    id: "5eed0000-0000-4000-8000-0000000d0c03",
    clientId: SEED.clients.bellhaven,
    matterId: SEED.matters.leaseRenewal,
    owner: priya,
    updatedBy: priya,
    hoursAgo: 75,
    title: "Lease amendment: Pier 4 warehouse",
    paragraphs: [
      "This First Amendment extends the lease of the Pier 4 warehouse between Harbor Point Properties LLC and Bellhaven Marine Supply Inc.",
      "The term is extended by five years. Base rent for the first extended year is $18.50 per square foot, rising 3% each year after.",
    ],
  },
  {
    id: "5eed0000-0000-4000-8000-0000000d0c04",
    clientId: SEED.clients.bellhaven,
    matterId: null,
    owner: dana,
    updatedBy: dana,
    hoursAgo: 24 * 12,
    title: "Engagement letter",
    paragraphs: [
      "Thank you for choosing Marrow & Lisle LLP. This letter sets out the scope of our work for Bellhaven Marine Supply Inc. and how we bill for it.",
      "Dana Okafor is the partner responsible for your matters. Please sign and return a copy.",
    ],
  },
  {
    id: "5eed0000-0000-4000-8000-0000000d0c05",
    clientId: SEED.clients.ridgeway,
    matterId: SEED.matters.ridgewayAcquisition,
    owner: sam,
    updatedBy: dana,
    hoursAgo: 5,
    title: "Due diligence request list",
    paragraphs: [
      "Ridgeway Holdings LLC asks the target to provide the following by the end of the month.",
      "Corporate records, the last three years of audited financial statements, material contracts, and any pending or threatened litigation.",
    ],
  },
  {
    id: "5eed0000-0000-4000-8000-0000000d0c06",
    clientId: SEED.clients.bellhaven,
    matterId: SEED.matters.contractDispute,
    owner: dana,
    updatedBy: dana,
    hoursAgo: 24 * 45,
    title: "Litigation hold notice",
    paragraphs: [
      "Bellhaven must keep every document and message about Coastline Freight, the supply agreement and the missed shipments.",
      "Do not delete email, texts or files on these subjects until the firm tells you in writing that the hold is lifted.",
    ],
  },
];

/** Seeds Docs' documents, once: skipped when the first is there. As the server, so they keep their own times. */
async function seedLocalDocs(db: SpectorDb): Promise<void> {
  await db.asServer(async (q) => {
    const first = await q.query("select 1 from public.documents where id = $1", [SEED_DOCS[0]!.id]);
    if (first.rows.length > 0) return;
    const text = (value: string) => [{ type: "text", text: value }];
    for (const d of SEED_DOCS) {
      const content = {
        type: "doc",
        content: [
          { type: "heading", attrs: { level: 1 }, content: text(d.title) },
          ...d.paragraphs.map((p) => ({ type: "paragraph", content: text(p) })),
        ],
      };
      // Its text is the editor's: one line per block. Made two days before its last change.
      const bodyText = [d.title, ...d.paragraphs].join("\n");
      // Each row goes in only where it still fits: its people, client and matter must still be there.
      await q.query(
        `insert into public.documents (id, workspace_id, client_id, matter_id, title, content, body_text, owner_id,
           created_by, updated_by, created_at, updated_at)
         select $1, $2, $3, $4, $5, $6::jsonb, $7, $8, $8, $9,
           now() - make_interval(hours => $10 + 48), now() - make_interval(hours => $10)
         where exists (select 1 from public.workspace_members where workspace_id = $2 and user_id = $8)
           and exists (select 1 from public.workspace_members where workspace_id = $2 and user_id = $9)
           and exists (select 1 from public.clients where id = $3 and workspace_id = $2 and deleted_at is null)
           and ($4::uuid is null or exists (select 1 from public.matters where id = $4 and workspace_id = $2 and deleted_at is null))
         on conflict (id) do nothing`,
        [d.id, SEED.firmId, d.clientId, d.matterId, d.title, JSON.stringify(content), bodyText, d.owner, d.updatedBy, d.hoursAgo],
      );
    }
  });
}

/** An occurrence's key: its original start, a wall-clock day and time in the firm's zone, as an ISO instant. */
const occurrenceKey = (day: string, time: string) =>
  `to_char(((${day}::date + ${time}::time) at time zone w.timezone) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;

/**
 * Seeds the calendar, once: skipped when the first event is there. Dated from the firm's today, so the week view
 * opens full; each wall-clock time becomes an instant in the firm's time zone. An event goes in only where its
 * organizer, client and matter are still there. A series' exceptions name their occurrence by its original start.
 */
async function seedLocalEvents(db: SpectorDb): Promise<void> {
  await db.asServer(async (q) => {
    const firm = await q.query<{ today: string; first: boolean }>(
      `select to_char((now() at time zone w.timezone)::date, 'YYYY-MM-DD') as today,
         exists (select 1 from public.events e where e.workspace_id = w.id) as first
       from public.workspaces w where w.id = $1`,
      [SEED.firmId],
    );
    const row = firm.rows[0];
    if (!row || row.first) return;
    for (const e of localEvents(row.today)) {
      await q.query(
        `insert into public.events (id, workspace_id, kind, title, description, location, video_url, client_id, matter_id,
           organizer_id, created_by, visibility, court, judge, courtroom, deponent, court_reporter,
           all_day, starts_at, ends_at, start_date, end_date, time_zone,
           responsible_id, backup_id, rule, trigger_event, trigger_date, count_days, done_at, done_by,
           recurrence, series_id, occurrence)
         select $1, w.id, $3::public.event_kind, $4, $5, $6, $7, $8, $9, $10, $10, $11, $12, $13, $14, $15, $16, $17,
           case when $17 then null else ($18::date + $19::time) at time zone w.timezone end,
           case when $17 then null else ($18::date + $19::time) at time zone w.timezone + make_interval(mins => $20) end,
           case when $17 then $21::date end, case when $17 then $22::date end, w.timezone,
           $23, $24, $25, $26, $27::date, $28,
           case when $29 then ($21::date + time '12:00') at time zone w.timezone end, case when $29 then $23::uuid end,
           $30, $31, case when $31::uuid is not null then ${occurrenceKey("$32", "$33")} end
         from public.workspaces w
         where w.id = $2
           and exists (select 1 from public.workspace_members where workspace_id = $2 and user_id = $10)
           and ($8::uuid is null or exists (select 1 from public.clients where id = $8 and workspace_id = $2 and deleted_at is null))
           and ($9::uuid is null or exists (select 1 from public.matters where id = $9 and workspace_id = $2 and deleted_at is null))
         on conflict (id) do nothing`,
        [
          e.id,
          SEED.firmId,
          e.kind,
          e.title,
          e.description,
          e.location,
          e.videoUrl,
          e.clientId,
          e.matterId,
          e.organizerId,
          e.visibility,
          e.court,
          e.judge,
          e.courtroom,
          e.deponent,
          e.courtReporter,
          e.allDay,
          e.allDay ? null : e.day,
          e.allDay ? null : e.start,
          e.allDay ? 0 : e.minutes,
          e.allDay ? e.startDate : null,
          e.allDay ? e.endDate : null,
          e.deadline?.responsibleId ?? null,
          e.deadline?.backupId ?? null,
          e.deadline?.rule ?? null,
          e.deadline?.triggerEvent ?? null,
          e.deadline?.triggerDate ?? null,
          e.deadline?.countDays ?? null,
          e.deadline?.done ?? false,
          e.recurrence,
          e.exceptionOf?.seriesId ?? null,
          e.exceptionOf?.day ?? null,
          e.exceptionOf?.start ?? null,
        ],
      );
      // An event is created live; a deleted occurrence then goes to the trash.
      if (e.deleted) await q.query("update public.events set deleted_at = now() where id = $1", [e.id]);
    }
    // Then the invitations, answered as planned, once every event is in: an out of office that declines invitations
    // answers for its organizer.
    for (const e of localEvents(row.today)) {
      if (e.guests.length === 0) continue;
      await q.query(
        `insert into public.event_guests (event_id, workspace_id, user_id, response, note, responded_at, added_by)
         select e.id, e.workspace_id, g.user_id, g.response, g.note, case when g.response <> 'needs_action' then now() end, e.organizer_id
         from public.events e
         cross join json_to_recordset($2::json) as g (user_id uuid, response text, note text)
         where e.id = $1 and g.user_id <> e.organizer_id and private.linked_visible_to(g.user_id, e.workspace_id, e.client_id, e.matter_id)
         on conflict do nothing`,
        [e.id, JSON.stringify(e.guests.map((g) => ({ user_id: g.userId, response: g.response, note: g.note })))],
      );
    }
    // Then the answers to single occurrences, each telling the organizer with its date, as an answer in the app does
    // (the seed has no one behind it to send them): the last one newest.
    for (const e of localEvents(row.today)) {
      if (e.allDay) continue;
      for (const [i, a] of e.occurrenceAnswers.entries()) {
        await q.query(
          `with answer as (
             insert into public.event_occurrence_answers (event_id, workspace_id, occurrence, user_id, response, note)
             select e.id, e.workspace_id, ${occurrenceKey("$3", "$4")}, $2, $5, $6
             from public.events e join public.workspaces w on w.id = e.workspace_id
             where e.id = $1 and exists (select 1 from public.event_guests g where g.event_id = e.id and g.user_id = $2)
             on conflict do nothing
             returning event_id, workspace_id, occurrence, user_id, response
           )
           insert into public.notifications (workspace_id, user_id, kind, object, record_id, event_id, detail, actor_id, occurrence, created_at)
           select a.workspace_id, e.organizer_id, 'rsvp', case when e.matter_id is not null then 'matter' when e.client_id is not null then 'client' end,
             coalesce(e.matter_id, e.client_id), e.id, a.response, a.user_id, a.occurrence, now() - make_interval(mins => $7)
           from answer a join public.events e on e.id = a.event_id`,
          [e.id, a.userId, a.day, e.start, a.response, a.note, (e.occurrenceAnswers.length - i) * 20],
        );
      }
    }
  });
}

async function seedPeople(db: SpectorDb): Promise<void> {
  await db.asServer(async (q) => {
    const firm = await q.query("select 1 from public.workspaces where id = $1", [SEED.firmId]);
    if (firm.rows.length > 0) return;

    for (const p of SEED_PEOPLE) {
      await q.query(
        `insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, jsonb_build_object('display_name', $3::text))
         on conflict (id) do nothing`,
        [p.userId, p.email, p.name],
      );
    }
    const owner = SEED_PEOPLE.find((p) => p.role === "owner")!;
    // The owner trigger makes the creator the firm's owner. The profile comes with the firm, so the log's first
    // line is its creation, not a change. It is an established firm: its owner isn't sent through the guided setup.
    await q.query(
      `insert into public.workspaces (id, kind, name, created_by, size, states, practice_areas, fee_models, setup_started_at)
       values ($1, 'org', $2, $3, $4, $5, $6, $7, now())`,
      [SEED.firmId, SEED.firmName, owner.userId, SEED.profile.size, SEED.profile.states, SEED.profile.practiceAreas, SEED.profile.feeModels],
    );
    for (const p of SEED_PEOPLE) {
      if (p === owner) continue;
      await q.query(
        `insert into public.workspace_members (workspace_id, user_id, role) values ($1, $2, $3::public.member_role)
         on conflict (workspace_id, user_id) do nothing`,
        [SEED.firmId, p.userId, p.role],
      );
    }
  });
}
