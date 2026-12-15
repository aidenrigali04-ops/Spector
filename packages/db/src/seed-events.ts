import { SEED } from "./seed-ids";

/**
 * The local firm's calendar: about forty invented events from three weeks before the firm's today to three weeks
 * after, densest in the current week, so the week view opens full whenever the demo is run. Dates are counted from
 * the Monday of today's week, which starts on Sunday as the week on screen does. Times are the firm's wall clock,
 * turned into instants by Postgres in the firm's time zone. Sam has one private event; the Ridgeway acquisition is
 * walled, so Priya sees its events as Busy. Six deadlines sit in the all-day row. A few meetings have guests, with
 * their answers (Slice 4a): Dana has invitations waiting. The dispute's week in review repeats every Friday (Slice
 * 4b): one occurrence is moved, one deleted, and two answered on their own, Priya's on her day out with her away
 * message. Places are invented; video links are on meet.example.
 */

export type SeedEventKind = "meeting" | "hearing" | "deposition" | "consultation" | "out_of_office" | "deadline";

/** What an out of office's decline says, unless its organizer writes their own. */
const AWAY = "Out of office. I'll reply when I'm back.";

/** A guest and the answer they gave, with a note if they left one. */
export interface SeedGuest {
  userId: string;
  response: "needs_action" | "yes" | "no" | "maybe";
  note: string | null;
}

/** A series guest's answer to one occurrence, named by the occurrence's original day (at the series' time). */
export interface SeedOccurrenceAnswer {
  userId: string;
  day: string;
  response: "yes" | "no" | "maybe";
  note: string | null;
}

interface SeedEventBase {
  id: string;
  kind: SeedEventKind;
  title: string;
  description: string | null;
  location: string | null;
  videoUrl: string | null;
  clientId: string | null;
  matterId: string | null;
  organizerId: string;
  visibility: "default" | "private";
  court: string | null;
  judge: string | null;
  courtroom: string | null;
  deponent: string | null;
  courtReporter: string | null;
  /** A deadline's (Slice 3); null for every other kind. */
  deadline: {
    responsibleId: string;
    backupId: string | null;
    rule: string | null;
    triggerEvent: string | null;
    triggerDate: string | null;
    countDays: number | null;
    /** Marked done by its responsible attorney at noon that day. */
    done: boolean;
  } | null;
  /** Invited firm members; none for a deadline or an out of office. */
  guests: SeedGuest[];
  /** A series' rule (Slice 4b), as the Repeat menu writes it; null for an event that doesn't repeat. */
  recurrence: string | null;
  /** An exception: its series and the occurrence it stands for, by its original day and start. */
  exceptionOf: { seriesId: string; day: string; start: string } | null;
  /** In the trash: an occurrence deleted on its own. */
  deleted: boolean;
  /** A series' guests' answers to single occurrences. */
  occurrenceAnswers: SeedOccurrenceAnswer[];
}

export type SeedEvent = SeedEventBase &
  (
    | { allDay: false; /** YYYY-MM-DD */ day: string; /** HH:MM on the firm's clock */ start: string; minutes: number }
    | { allDay: true; startDate: string; /** Exclusive */ endDate: string }
  );

const { dana, sam, priya } = SEED.people;
const { bellhaven, ridgeway } = SEED.clients;
const { contractDispute: dispute, leaseRenewal: lease, ridgewayAcquisition: acquisition } = SEED.matters;

const COURT = "New York County Supreme Court";
const JUDGE = "Hon. Ellen Marsh";
const COURTROOM = "Part 48, Courtroom 412";
const REPORTER = "Lakeside Reporting Services";

type Weekday = 1 | 2 | 3 | 4 | 5;
interface Plan {
  /** Weeks from today's week: -3 to 3. */
  week: number;
  weekday: Weekday;
  start: string;
  minutes: number;
  kind: Exclude<SeedEventKind, "out_of_office" | "deadline">;
  title: string;
  organizer: string;
  client: string;
  matter?: string;
  private?: true;
  description?: string;
  location?: string;
  video?: string;
  deponent?: string;
  /** Who's invited, and how they answered. */
  guests?: [string, SeedGuest["response"], string?][];
  /** A series: its rule, answers to single occurrences and occurrences changed on their own, by weeks from today's. */
  series?: {
    rule: string;
    answers: [string, number, SeedOccurrenceAnswer["response"], string?][];
    exceptions: ({ week: number; deleted: true } | { week: number; weekday: Weekday })[];
  };
}

const hearing = { location: "Courthouse, Room 412" };

/** The plan, week by week. */
const PLANS: Plan[] = [
  // Three weeks back.
  { week: -3, weekday: 2, start: "10:00", minutes: 60, kind: "meeting", title: "Kickoff: Bellhaven contract dispute", organizer: dana, client: bellhaven, matter: dispute, location: "Conference room A" },
  { week: -3, weekday: 4, start: "15:00", minutes: 45, kind: "consultation", title: "Intake: Ridgeway acquisition", organizer: dana, client: ridgeway, matter: acquisition, video: "ridgeway-intake" },
  // Two weeks back. From here, every Friday: the dispute's week in review. Last week's was called off; Priya
  // declined this week's, on her day out, with her away message; Sam can't make next week's; the one after moves
  // to the Thursday.
  {
    week: -2, weekday: 5, start: "16:00", minutes: 30, kind: "meeting", title: "Bellhaven: week in review", organizer: dana, client: bellhaven, matter: dispute, video: "bellhaven-review", guests: [[sam, "yes"], [priya, "yes"]],
    series: { rule: "FREQ=WEEKLY;BYDAY=FR", answers: [[priya, 0, "no", AWAY], [sam, 1, "no"]], exceptions: [{ week: -1, deleted: true }, { week: 2, weekday: 4 }] },
  },
  { week: -2, weekday: 2, start: "11:00", minutes: 30, kind: "meeting", title: "Harbor Point: first draft of the lease amendment", organizer: dana, client: bellhaven, matter: lease, video: "harbor-point-draft" },
  { week: -2, weekday: 3, start: "13:00", minutes: 90, kind: "meeting", title: "Bellhaven document collection", organizer: priya, client: bellhaven, matter: dispute, location: "Bellhaven Marine Supply, warehouse office" },
  { week: -2, weekday: 4, start: "09:30", minutes: 150, kind: "deposition", title: "Deposition of Bellhaven's warehouse manager", organizer: sam, client: bellhaven, matter: dispute, location: "Marrow & Lisle, 14th floor", deponent: "Rosa Delgado (Bellhaven Marine Supply Inc.)" },
  // Last week.
  { week: -1, weekday: 2, start: "09:30", minutes: 45, kind: "hearing", title: "Preliminary conference", organizer: dana, client: bellhaven, matter: dispute, ...hearing, guests: [[sam, "yes"]] },
  { week: -1, weekday: 3, start: "14:00", minutes: 120, kind: "meeting", title: "Ridgeway management presentation", organizer: sam, client: ridgeway, matter: acquisition, location: "Conference room A" },
  { week: -1, weekday: 4, start: "10:00", minutes: 60, kind: "meeting", title: "Site visit: Pier 4 warehouse", organizer: priya, client: bellhaven, matter: lease, location: "Pier 4 warehouse" },
  { week: -1, weekday: 5, start: "11:00", minutes: 30, kind: "consultation", title: "Bellhaven: employment question", organizer: sam, client: bellhaven, video: "bellhaven-employment" },
  // This week.
  { week: 0, weekday: 1, start: "11:00", minutes: 45, kind: "meeting", title: "Call with Ridgeway's CFO", organizer: sam, client: ridgeway, matter: acquisition, video: "ridgeway-cfo" },
  { week: 0, weekday: 1, start: "14:00", minutes: 60, kind: "meeting", title: "Lease amendment review", organizer: dana, client: bellhaven, matter: lease, location: "Conference room B" },
  { week: 0, weekday: 2, start: "08:30", minutes: 60, kind: "meeting", title: "Deposition prep: Coastline's operations manager", organizer: dana, client: bellhaven, matter: dispute, location: "Conference room A", guests: [[sam, "yes"], [priya, "yes"]] },
  { week: 0, weekday: 2, start: "10:00", minutes: 180, kind: "deposition", title: "Deposition of Coastline's operations manager", organizer: sam, client: bellhaven, matter: dispute, location: "Marrow & Lisle, 14th floor", deponent: "Glen Whitaker (Coastline Freight Co.)", description: "Second and third shipments, the March emails, and the notice under section 11." },
  { week: 0, weekday: 2, start: "12:00", minutes: 60, kind: "meeting", title: "Lunch with Bellhaven's general counsel", organizer: dana, client: bellhaven, location: "Harborview Grill" },
  { week: 0, weekday: 2, start: "15:00", minutes: 30, kind: "meeting", title: "Bellhaven: settlement authority", organizer: sam, client: bellhaven, matter: dispute, private: true, video: "bellhaven-authority" },
  { week: 0, weekday: 3, start: "09:30", minutes: 60, kind: "hearing", title: "Hearing: motion to compel", organizer: dana, client: bellhaven, matter: dispute, description: "Argue Bellhaven's motion to compel Coastline's shipping records.", ...hearing, guests: [[sam, "maybe", "I'll be there if the deposition prep runs short."]] },
  { week: 0, weekday: 3, start: "13:00", minutes: 90, kind: "meeting", title: "Ridgeway diligence review", organizer: dana, client: ridgeway, matter: acquisition, location: "Conference room A" },
  { week: 0, weekday: 3, start: "14:00", minutes: 30, kind: "consultation", title: "Bellhaven: insurance coverage", organizer: dana, client: bellhaven, video: "bellhaven-coverage" },
  { week: 0, weekday: 4, start: "10:00", minutes: 90, kind: "meeting", title: "Lease negotiation with Harbor Point Properties", organizer: priya, client: bellhaven, matter: lease, location: "Harbor Point Properties, Pier 4 office", guests: [[dana, "needs_action"]] },
  { week: 0, weekday: 4, start: "10:30", minutes: 30, kind: "meeting", title: "Ridgeway board call", organizer: sam, client: ridgeway, matter: acquisition, video: "ridgeway-board", guests: [[dana, "yes"]] },
  { week: 0, weekday: 4, start: "14:00", minutes: 60, kind: "hearing", title: "Settlement conference", organizer: dana, client: bellhaven, matter: dispute, ...hearing },
  { week: 0, weekday: 5, start: "11:00", minutes: 60, kind: "meeting", title: "Ridgeway: purchase agreement markup", organizer: sam, client: ridgeway, matter: acquisition, video: "ridgeway-markup" },
  // Next week.
  { week: 1, weekday: 2, start: "10:00", minutes: 240, kind: "deposition", title: "Deposition of Coastline's CFO", organizer: sam, client: bellhaven, matter: dispute, location: "Marrow & Lisle, 14th floor", deponent: "Alan Pryce (Coastline Freight Co.)", guests: [[dana, "needs_action"]] },
  { week: 1, weekday: 3, start: "15:00", minutes: 60, kind: "meeting", title: "Ridgeway: signing prep", organizer: dana, client: ridgeway, matter: acquisition, location: "Conference room B" },
  { week: 1, weekday: 4, start: "11:00", minutes: 30, kind: "meeting", title: "Lease amendment: execution call", organizer: dana, client: bellhaven, matter: lease, video: "harbor-point-execution" },
  { week: 1, weekday: 5, start: "10:00", minutes: 360, kind: "meeting", title: "Mediation: Bellhaven and Coastline", organizer: dana, client: bellhaven, matter: dispute, location: "Mediation center, 3rd floor" },
  // Two weeks ahead.
  { week: 2, weekday: 2, start: "14:00", minutes: 45, kind: "consultation", title: "Bellhaven: new vessel supply contract", organizer: dana, client: bellhaven, video: "bellhaven-vessel" },
  { week: 2, weekday: 3, start: "09:30", minutes: 90, kind: "hearing", title: "Hearing: summary judgment", organizer: dana, client: bellhaven, matter: dispute, ...hearing },
  { week: 2, weekday: 4, start: "10:00", minutes: 60, kind: "meeting", title: "Ridgeway closing call", organizer: sam, client: ridgeway, matter: acquisition, video: "ridgeway-closing" },
  // Three weeks ahead.
  { week: 3, weekday: 2, start: "09:30", minutes: 60, kind: "hearing", title: "Pretrial conference", organizer: dana, client: bellhaven, matter: dispute, ...hearing },
  { week: 3, weekday: 4, start: "13:00", minutes: 60, kind: "meeting", title: "Ridgeway: post-closing review", organizer: sam, client: ridgeway, matter: acquisition, location: "Conference room A" },
];

interface DeadlinePlan {
  week: number;
  weekday: Weekday;
  title: string;
  client: string;
  matter: string;
  responsible: string;
  backup?: string;
  rule?: string;
  /** What it counts from, and when: weeks and weekday as above. Counted deadlines keep the count. */
  trigger?: { name: string; week: number; weekday: Weekday; counted: boolean };
  done?: true;
}

/**
 * The deadlines: the dispute's two from the preliminary conference order count from one trigger, so moving it moves
 * both; one is done; the lease's renewal notice is Priya's; Ridgeway's filing is behind the wall Priya is outside.
 */
const PC_ORDER = { name: "Preliminary conference order", week: -1, weekday: 2 as Weekday, counted: true };
const DEADLINES: DeadlinePlan[] = [
  { week: -2, weekday: 5, title: "Initial disclosures served", client: bellhaven, matter: dispute, responsible: dana, backup: sam, rule: "CPLR 3101(a)", done: true },
  { week: 0, weekday: 1, title: "Reply papers due: motion to compel", client: bellhaven, matter: dispute, responsible: sam, backup: dana, rule: "CPLR 2214(b)", trigger: { name: "Opposition served", week: -1, weekday: 4, counted: true } },
  { week: 1, weekday: 4, title: "Expert disclosure due", client: bellhaven, matter: dispute, responsible: dana, backup: sam, rule: "Preliminary conference order, paragraph 6", trigger: PC_ORDER },
  { week: 3, weekday: 3, title: "Note of issue due", client: bellhaven, matter: dispute, responsible: dana, backup: sam, rule: "Preliminary conference order, paragraph 9", trigger: PC_ORDER },
  { week: 2, weekday: 5, title: "Renewal notice to Harbor Point due", client: bellhaven, matter: lease, responsible: priya, backup: dana, rule: "Lease section 3.2: notice 90 days before expiry" },
  { week: 1, weekday: 1, title: "Ridgeway: HSR filing due", client: ridgeway, matter: acquisition, responsible: sam, backup: dana, rule: "Purchase agreement section 6.4" },
];

/** Every Monday: the dispute's check-in. */
const CHECK_INS: Plan[] = [-3, -2, -1, 0, 1, 2, 3].map((week) => ({
  week,
  weekday: 1,
  start: "09:30",
  minutes: 30,
  kind: "meeting",
  title: "Bellhaven dispute: weekly check-in",
  organizer: dana,
  client: bellhaven,
  matter: dispute,
  video: "bellhaven-weekly",
}));

const DAY = 86_400_000;
const addDays = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);
const eventId = (n: number) => `5eed0000-0000-4000-8000-0000e${n.toString(16).padStart(7, "0")}`;

/** The firm's calendar around `today` (YYYY-MM-DD on the firm's clock). The same day always gives the same events. */
export function localEvents(today: string): SeedEvent[] {
  // The week on screen starts on Sunday; its working days start the day after.
  const monday = addDays(today, 1 - new Date(`${today}T00:00:00Z`).getUTCDay());
  const on = (week: number, weekday: Weekday) => addDays(monday, week * 7 + weekday - 1);
  const plans = [...CHECK_INS, ...PLANS].sort((a, b) => a.week - b.week || a.weekday - b.weekday || a.start.localeCompare(b.start));
  const timed: (SeedEvent & { allDay: false })[] = plans.map((p, i) => ({
    id: eventId(i + 1),
    kind: p.kind,
    title: p.title,
    description: p.description ?? null,
    location: p.location ?? null,
    videoUrl: p.video ? `https://meet.example/${p.video}` : null,
    clientId: p.client,
    matterId: p.matter ?? null,
    organizerId: p.organizer,
    visibility: p.private ? "private" : "default",
    court: p.kind === "hearing" ? COURT : null,
    judge: p.kind === "hearing" ? JUDGE : null,
    courtroom: p.kind === "hearing" ? COURTROOM : null,
    deponent: p.deponent ?? null,
    courtReporter: p.kind === "deposition" ? REPORTER : null,
    deadline: null,
    guests: (p.guests ?? []).map(([userId, response, note]) => ({ userId, response, note: note ?? null })),
    recurrence: p.series?.rule ?? null,
    exceptionOf: null,
    deleted: false,
    occurrenceAnswers: (p.series?.answers ?? []).map(([userId, week, response, note]) => ({ userId, day: on(week, p.weekday), response, note: note ?? null })),
    allDay: false as const,
    day: on(p.week, p.weekday),
    start: p.start,
    minutes: p.minutes,
  }));
  // Priya is out from this Friday through Monday.
  const away: SeedEvent = {
    id: eventId(timed.length + 1),
    kind: "out_of_office",
    title: "Priya out of office",
    description: null,
    location: null,
    videoUrl: null,
    clientId: null,
    matterId: null,
    organizerId: priya,
    visibility: "default",
    court: null,
    judge: null,
    courtroom: null,
    deponent: null,
    courtReporter: null,
    deadline: null,
    guests: [],
    recurrence: null,
    exceptionOf: null,
    deleted: false,
    occurrenceAnswers: [],
    allDay: true,
    startDate: addDays(monday, 4),
    endDate: addDays(monday, 8),
  };
  const deadlines: SeedEvent[] = DEADLINES.map((d, i) => {
    const date = on(d.week, d.weekday);
    const trigger = d.trigger ? on(d.trigger.week, d.trigger.weekday) : null;
    return {
      id: eventId(timed.length + 2 + i),
      kind: "deadline",
      title: d.title,
      description: null,
      location: null,
      videoUrl: null,
      clientId: d.client,
      matterId: d.matter,
      organizerId: d.responsible,
      visibility: "default",
      court: null,
      judge: null,
      courtroom: null,
      deponent: null,
      courtReporter: null,
      deadline: {
        responsibleId: d.responsible,
        backupId: d.backup ?? null,
        rule: d.rule ?? null,
        triggerEvent: d.trigger?.name ?? null,
        triggerDate: trigger,
        countDays: trigger && d.trigger?.counted ? Math.round((Date.parse(date) - Date.parse(trigger)) / DAY) : null,
        done: d.done ?? false,
      },
      guests: [],
      recurrence: null,
      exceptionOf: null,
      deleted: false,
      occurrenceAnswers: [],
      allDay: true,
      startDate: date,
      endDate: addDays(date, 1),
    };
  });
  // Each series' occurrences changed on their own: copies of the series at their new times, each guest keeping
  // their answer to that occurrence, else to the series, as the app makes them.
  const exceptions: SeedEvent[] = plans.flatMap((p, i) => {
    const series = timed[i]!;
    return (p.series?.exceptions ?? []).map((x) => {
      const original = on(x.week, p.weekday);
      const answer = (userId: string) => series.occurrenceAnswers.find((a) => a.userId === userId && a.day === original);
      return {
        ...series,
        guests: series.guests.map((g) => {
          const a = answer(g.userId);
          return a ? { userId: g.userId, response: a.response, note: a.note } : g;
        }),
        recurrence: null,
        exceptionOf: { seriesId: series.id, day: original, start: series.start },
        deleted: "deleted" in x,
        occurrenceAnswers: [],
        day: "weekday" in x ? on(x.week, x.weekday) : original,
      };
    });
  });
  const firstException = timed.length + 2 + deadlines.length;
  return [...timed, away, ...deadlines, ...exceptions.map((e, i) => ({ ...e, id: eventId(firstException + i) }))];
}
