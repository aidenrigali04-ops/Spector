/*
 * M7 Meetings, slice 1: which list a meeting sits in, what a new or edited meeting must hold, and how notes are
 * shared. No recording and no AI: a meeting is a time, its client and matter, and the notes people type.
 *
 * A scheduled meeting is never treated as attended on its own. When its time passes it waits in Needs review
 * until a person marks it completed (or canceled).
 */
import { zonedParts, zonedTime } from "../crm/time";
import { searchQuery, wordsIn } from "../messages/search";

export * from "./on-calendar";
export * from "./spector";

export const MEETING_STATES = ["scheduled", "completed", "canceled"] as const;
export type MeetingState = (typeof MEETING_STATES)[number];

export const MEETING_VIEWS = ["upcoming", "review", "completed"] as const;
export type MeetingView = (typeof MEETING_VIEWS)[number];

/** Each list: its tab's name and what it says when it's empty. */
export const MEETING_VIEW: Record<MeetingView, { label: string; empty: string }> = {
  upcoming: { label: "Upcoming", empty: "No meetings coming up." },
  review: { label: "Needs review", empty: "Nothing to review. Meetings land here when their time has passed." },
  completed: { label: "Completed", empty: "No completed meetings yet." },
};

export const NOTE_VISIBILITIES = ["private", "matter"] as const;
export type NoteVisibility = (typeof NOTE_VISIBILITIES)[number];

/** Who reads a note, in the words the page uses. */
export const NOTE_VISIBILITY: Record<NoteVisibility, { label: string; hint: string }> = {
  private: { label: "Private", hint: "Only you can see these notes." },
  matter: { label: "Shared", hint: "Everyone who can open this meeting can read these notes." },
};

/** What the database takes in a note's body. */
export const MAX_NOTE = 100_000;
export const MAX_MEETING_TITLE = 300;

/**
 * The list a meeting sits in at `now`. A scheduled meeting is upcoming until it ends, then needs review: its time
 * passing doesn't make it attended. A completed or canceled meeting is done, and Completed lists both.
 */
export function meetingView(m: { state: MeetingState; endsAt: string }, now: Date): MeetingView {
  if (m.state !== "scheduled") return "completed";
  return Date.parse(m.endsAt) > now.getTime() ? "upcoming" : "review";
}

/** Reads a view from the address; anything else is Upcoming. */
export function parseMeetingView(raw: unknown): MeetingView {
  return MEETING_VIEWS.includes(raw as MeetingView) ? (raw as MeetingView) : "upcoming";
}

/** Upcoming runs soonest first; the other lists, most recent first. */
export function sortForView<T extends { startsAt: string }>(view: MeetingView, list: readonly T[]): T[] {
  const sign = view === "upcoming" ? 1 : -1;
  return [...list].sort((a, b) => sign * (Date.parse(a.startsAt) - Date.parse(b.startsAt)));
}

/** Meetings grouped under the day they start on the firm's clocks, keeping the list's order. */
export function groupByDay<T extends { startsAt: string }>(list: readonly T[], timeZone: string): { date: string; meetings: T[] }[] {
  const groups: { date: string; meetings: T[] }[] = [];
  for (const m of list) {
    const date = zonedParts(new Date(m.startsAt), timeZone).date;
    const last = groups.at(-1);
    if (last?.date === date) last.meetings.push(m);
    else groups.push({ date, meetings: [m] });
  }
  return groups;
}

export interface MeetingInput {
  title: string;
  startsAt: string;
  endsAt: string;
  timeZone: string;
  matterId: string | null;
  clientId: string | null;
}
export type MeetingInputField = "title" | "when" | "timeZone" | "link";
export type ParsedMeetingInput = { ok: true; value: MeetingInput } | { ok: false; field: MeetingInputField; message: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

function realZone(z: unknown): z is string {
  if (typeof z !== "string" || !z) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: z });
    return true;
  } catch {
    return false;
  }
}

const nextDay = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

const optionalId = (v: unknown): string | null | undefined => (v === null || v === undefined || v === "" ? null : typeof v === "string" && UUID.test(v) ? v : undefined);

/**
 * A meeting as the form sends it: a title, a date with start and end times read on `timeZone`'s clocks, and an
 * optional matter or client. An end at or before the start is refused (00:00 is the midnight it runs to); so is an
 * id that isn't one.
 */
export function parseMeetingInput(raw: unknown): ParsedMeetingInput {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, field: "title", message: "Add a title" };
  const r = raw as Record<string, unknown>;
  const title = typeof r.title === "string" ? r.title.trim() : "";
  if (!title) return { ok: false, field: "title", message: "Add a title" };
  if (title.length > MAX_MEETING_TITLE) return { ok: false, field: "title", message: `Keep the title under ${MAX_MEETING_TITLE} characters` };
  if (!realZone(r.timeZone)) return { ok: false, field: "timeZone", message: "Choose a time zone" };
  const { date, start, end } = r;
  if (typeof date !== "string" || !DATE.test(date) || Number.isNaN(Date.parse(date))) return { ok: false, field: "when", message: "Choose the date" };
  if (typeof start !== "string" || !TIME.test(start) || typeof end !== "string" || !TIME.test(end)) return { ok: false, field: "when", message: "Choose the times" };
  const startsAt = zonedTime(date, start, r.timeZone);
  // An end of 00:00 is the midnight the meeting runs to, as on a calendar.
  const endsAt = end === "00:00" && start !== "00:00" ? zonedTime(nextDay(date), end, r.timeZone) : zonedTime(date, end, r.timeZone);
  if (endsAt <= startsAt) return { ok: false, field: "when", message: "Ends before it starts" };
  const matterId = optionalId(r.matterId);
  const clientId = optionalId(r.clientId);
  if (matterId === undefined || clientId === undefined) return { ok: false, field: "link", message: "Choose a client or matter from the list" };
  return { ok: true, value: { title, startsAt, endsAt, timeZone: r.timeZone, matterId, clientId } };
}

/** A meeting's date and times as the form's fields hold them, on `timeZone`'s clocks. */
export function meetingFields(m: { startsAt: string; endsAt: string }, timeZone: string): { date: string; start: string; end: string } {
  const s = zonedParts(new Date(m.startsAt), timeZone);
  return { date: s.date, start: s.time, end: zonedParts(new Date(m.endsAt), timeZone).time };
}

/** A new meeting's fields: the next half hour, for 30 minutes. */
export function nextHalfHour(now: Date, timeZone: string): { date: string; start: string; end: string } {
  const step = 30 * 60_000;
  const start = Math.ceil((now.getTime() + 1) / step) * step;
  return meetingFields({ startsAt: new Date(start).toISOString(), endsAt: new Date(start + step).toISOString() }, timeZone);
}

// ───────────────────────────── slice 2: people and consent ─────────────────────────────

export const ATTENDANCE = ["unknown", "attended", "absent"] as const;
export type Attendance = (typeof ATTENDANCE)[number];
export const ATTENDANCE_LABEL: Record<Attendance, string> = { unknown: "Not marked", attended: "Attended", absent: "Didn't attend" };

export const CONSENT_PURPOSES = ["transcription", "ai_use", "sharing"] as const;
export type ConsentPurpose = (typeof CONSENT_PURPOSES)[number];
export const CONSENT_PURPOSE_LABEL: Record<ConsentPurpose, string> = { transcription: "Transcription", ai_use: "AI use", sharing: "Sharing" };

export const CONSENT_DECISIONS = ["granted", "refused", "withdrawn"] as const;
export type ConsentDecision = (typeof CONSENT_DECISIONS)[number];

/** The consent notice people are shown today. A new notice gets a new version; old records keep theirs. */
export const CONSENT_NOTICE_VERSION = "2026-12";

/**
 * What a consent record may say on the page. It records what the person decided, never what a meeting app did:
 * Spector doesn't control another app's recording.
 */
export const CONSENT_SCOPE_NOTE = "This records what the person decided. It doesn't start or stop recording in your meeting app.";

export interface ConsentRecord {
  purpose: ConsentPurpose;
  decision: ConsentDecision;
  decidedAt: string;
  noticeVersion: string;
  recordedBy: string;
}

/** Where one purpose stands for a person: their latest decision, or none. An invitation is never consent. */
export type ConsentStanding = { state: "none" } | { state: ConsentDecision; at: string; noticeVersion: string; recordedBy: string };

/** Each purpose's standing for one person, from their records (any order). The latest decision wins. */
export function consentStanding(records: readonly ConsentRecord[]): Record<ConsentPurpose, ConsentStanding> {
  const out = Object.fromEntries(CONSENT_PURPOSES.map((p) => [p, { state: "none" }])) as Record<ConsentPurpose, ConsentStanding>;
  const latest = new Map<ConsentPurpose, ConsentRecord>();
  for (const r of records) {
    const was = latest.get(r.purpose);
    if (!was || Date.parse(r.decidedAt) >= Date.parse(was.decidedAt)) latest.set(r.purpose, r);
  }
  for (const [purpose, r] of latest) out[purpose] = { state: r.decision, at: r.decidedAt, noticeVersion: r.noticeVersion, recordedBy: r.recordedBy };
  return out;
}

/** Whether a decision can be recorded on top of where a purpose stands: only given consent can be withdrawn. */
export function canRecord(standing: ConsentStanding, decision: ConsentDecision): boolean {
  return decision !== "withdrawn" || standing.state === "granted";
}

/** The words for a standing, with its time on `timeZone`'s clocks when it has one. */
export function standingLabel(s: ConsentStanding, timeZone: string): string {
  if (s.state === "none") return "No consent recorded";
  const at = new Intl.DateTimeFormat("en-US", { timeZone, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(s.at));
  return `${s.state === "granted" ? "Granted" : s.state === "refused" ? "Refused" : "Withdrawn"} ${at}`;
}

/** How many of `people` have given consent for `purpose` that stands. A person with no record hasn't. */
export function consentCount(people: readonly { consent: Record<ConsentPurpose, ConsentStanding> }[], purpose: ConsentPurpose): number {
  return people.filter((p) => p.consent[purpose].state === "granted").length;
}

export type ParticipantInput = { kind: "member"; userId: string; invited: boolean } | { kind: "guest"; name: string; email: string | null; invited: boolean };

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** A person to add, as the form sends them: a firm member, or a guest by name with an optional email. */
export function parseParticipantInput(raw: unknown): { ok: true; value: ParticipantInput } | { ok: false; message: string } {
  if (!raw || typeof raw !== "object") return { ok: false, message: "Choose someone to add" };
  const r = raw as Record<string, unknown>;
  const invited = r.invited !== false;
  if (r.kind === "member") {
    return typeof r.userId === "string" && UUID.test(r.userId) ? { ok: true, value: { kind: "member", userId: r.userId, invited } } : { ok: false, message: "Choose someone to add" };
  }
  if (r.kind === "guest") {
    const name = typeof r.name === "string" ? r.name.trim() : "";
    if (!name) return { ok: false, message: "Add their name" };
    if (name.length > 200) return { ok: false, message: "Keep the name under 200 characters" };
    const email = typeof r.email === "string" && r.email.trim() ? r.email.trim() : null;
    if (email && (!EMAIL.test(email) || email.length > 320)) return { ok: false, message: "Check the email address" };
    return { ok: true, value: { kind: "guest", name, email, invited } };
  }
  return { ok: false, message: "Choose someone to add" };
}

// ───────────────────────────── redesign R1: Home and the shell ─────────────────────────────

/** How a meeting happens. Unset means nobody said; a meeting made from an event then goes by the event. */
export const MEETING_MEDIA = ["video", "phone", "in_person"] as const;
export type MeetingMedium = (typeof MEETING_MEDIA)[number];

/** What Quick note starts: a phone call or an in-person meeting, or plain notes. Each opens on its own title. */
export const QUICK_NOTES = {
  note: { label: "Quick note", title: "Quick note", medium: null },
  phone: { label: "Phone call", title: "Phone call", medium: "phone" },
  in_person: { label: "In person", title: "In-person meeting", medium: "in_person" },
} as const satisfies Record<string, { label: string; title: string; medium: MeetingMedium | null }>;
export type QuickNoteKind = keyof typeof QUICK_NOTES;
export function isQuickNoteKind(raw: unknown): raw is QuickNoteKind {
  return typeof raw === "string" && Object.hasOwn(QUICK_NOTES, raw);
}

const VIDEO_HOSTS: [RegExp, string][] = [
  [/(^|\.)zoom\.us$/, "Zoom"],
  [/(^|\.)zoomgov\.com$/, "Zoom"],
  [/^meet\.google\.com$/, "Google Meet"],
  [/^teams\.(microsoft|live)\.com$/, "Teams"],
  [/(^|\.)webex\.com$/, "Webex"],
];

/** The service a video link is on, by its host ("Zoom"), or "Video call" for one Spector doesn't know. */
export function videoService(url: string): string {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return "Video call";
  }
  return VIDEO_HOSTS.find(([re]) => re.test(host))?.[1] ?? "Video call";
}

/** A call's link that came in as the place, as invitations read from a file have it. Only a service Spector knows: any other link may be a map. */
export function callLinkIn(location: string | null): string | null {
  return (location?.match(/https:\/\/[^\s<>"',;]+/gi) ?? []).find((url) => videoService(url) !== "Video call") ?? null;
}

/**
 * How a meeting happened, as Home says it: its own medium when someone said ("Phone", "In person", a video call
 * named by its link), else its calendar event's video link or place. Null when nothing says.
 */
export function howItHappened(m: { medium: MeetingMedium | null; videoUrl: string | null; location: string | null }): string | null {
  if (m.medium === "phone") return "Phone";
  if (m.medium === "in_person") return "In person";
  const link = m.videoUrl ?? callLinkIn(m.location);
  if (m.medium === "video" || link) return link ? videoService(link) : "Video call";
  return m.location ? "In person" : null;
}

/** How many minutes a meeting's times are apart. */
export const minutesLong = (startsAt: string, endsAt: string) => Math.max(0, Math.round((Date.parse(endsAt) - Date.parse(startsAt)) / 60_000));

/** A meeting's length from its times: "45 min", "1 hr", "1 hr 30 min". */
export function lengthLabel(startsAt: string, endsAt: string): string {
  const minutes = minutesLong(startsAt, endsAt);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} hr` : `${h} hr ${m} min`;
}

/** How many people the first words of a time entry name, before "and 2 others". */
const NAMED_AT_MOST = 3;

/**
 * The first words of a time entry for a meeting, for the person to finish: how it happened and who else was there
 * ("Phone call with Mara Quinlan"). Never its title or a note, since an entry can end up on the client's bill. Who
 * attended, or whoever wasn't marked absent when nobody was marked as there.
 */
export function timeNarrative(how: string | null, people: readonly { userId: string | null; name: string; attendance: Attendance }[], viewerId: string): string {
  const what = how === "Phone" ? "Phone call" : how === null || how === "In person" ? "Meeting" : "Video call";
  const others = people.filter((p) => p.userId !== viewerId);
  const came = people.some((p) => p.attendance === "attended") ? others.filter((p) => p.attendance === "attended") : others.filter((p) => p.attendance !== "absent");
  const names = came.map((p) => p.name.trim()).filter(Boolean);
  if (names.length === 0) return what;
  const more = names.length - NAMED_AT_MOST;
  return `${what} with ${new Intl.ListFormat("en").format(more > 0 ? [...names.slice(0, NAMED_AT_MOST), more === 1 ? "1 other" : `${more} others`] : names)}`;
}

/**
 * Which meetings Home shows, from its address: everything (Home), meetings colleagues run that the person can open
 * (Shared with me), the ones they run or wrote in (My notes), the ones on no matter (Not filed), or one matter's.
 */
export type MeetingsFolder = { kind: "home" } | { kind: "shared" } | { kind: "mine" } | { kind: "unfiled" } | { kind: "matter"; matterId: string };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The longest search Home takes. */
export const MAX_MEETING_SEARCH = 200;

/** Home's folder (`?in=shared|mine|unfiled` or `?matter=<id>`) and search (`?q=`). Anything else is Home. */
export function parseMeetingsAddress(params: Record<string, string | string[] | undefined>): { folder: MeetingsFolder; q: string } {
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const q = one(params.q).trim().slice(0, MAX_MEETING_SEARCH);
  const matter = one(params.matter);
  if (UUID_RE.test(matter)) return { folder: { kind: "matter", matterId: matter.toLowerCase() }, q };
  const into = one(params.in);
  if (into === "shared" || into === "mine" || into === "unfiled") return { folder: { kind: into }, q };
  return { folder: { kind: "home" }, q };
}

/** The most words a search looks for; the rest are left out. */
const MAX_TERMS = 12;

/** What a search looks for, each word or "phrase in quotes" for Postgres' to_tsquery: a meeting has every one of them, in its title or its notes. */
export function meetingTerms(q: string): string[] {
  return [...q.slice(0, MAX_MEETING_SEARCH).matchAll(/"([^"]*)"|[^\s"]+/g)]
    .map((m) => ({ key: null, value: m[1] ?? m[0], quoted: m[1] !== undefined, not: false }))
    .filter((p) => wordsIn(p.value).length > 0)
    .slice(0, MAX_TERMS)
    .map((p) => searchQuery([p])!);
}

/** Home's address for a folder, keeping nothing else. */
export function meetingsHref(folder: MeetingsFolder): string {
  if (folder.kind === "home") return "/meetings";
  if (folder.kind === "matter") return `/meetings?matter=${folder.matterId}`;
  return `/meetings?in=${folder.kind}`;
}

/** The day (YYYY-MM-DD) an instant falls on, on `timeZone`'s clocks. */
export function dayIn(at: Date, timeZone: string): string {
  return zonedParts(at, timeZone).date;
}

// ───────────────────────────── redesign R2: the notepad ─────────────────────────────

/** The note templates a meeting can follow: each gives the notepad its headings. */
export const MEETING_TEMPLATES = ["client_intake", "settlement_call", "deposition_prep", "witness_interview", "engagement_call"] as const;
export type MeetingTemplate = (typeof MEETING_TEMPLATES)[number];

export const MEETING_TEMPLATE: Record<MeetingTemplate, { label: string; headings: readonly string[] }> = {
  client_intake: { label: "Client intake", headings: ["Who they are", "What happened", "Key dates and deadlines", "Other parties", "Conflicts to check", "Next steps"] },
  settlement_call: { label: "Settlement call", headings: ["Where things stand", "Their position", "Our authority", "Offers and counteroffers", "Next steps"] },
  deposition_prep: { label: "Deposition prep", headings: ["The witness", "Topics to cover", "Documents to review", "Likely objections", "Next steps"] },
  witness_interview: { label: "Witness interview", headings: ["Who the witness is", "What they saw", "Timeline", "Documents they have", "Credibility notes", "Follow-up"] },
  engagement_call: { label: "Engagement call", headings: ["Scope of the work", "Fees and billing", "Conflicts", "Who we'll hear from", "Next steps"] },
};

export function isMeetingTemplate(raw: unknown): raw is MeetingTemplate {
  return typeof raw === "string" && (MEETING_TEMPLATES as readonly string[]).includes(raw);
}

/** A template's structure as editor blocks: each heading, with an empty point under it to write in. */
export function templateBlocks(template: MeetingTemplate): object[] {
  return MEETING_TEMPLATE[template].headings.flatMap((h) => [
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: h }] },
    { type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph" }] }] },
  ]);
}

/** A note written before the notepad, as editor blocks: one paragraph per line. */
export function textBlocks(text: string): object[] {
  return text.split("\n").map((line) => (line ? { type: "paragraph", content: [{ type: "text", text: line }] } : { type: "paragraph" }));
}

/** Who someone is in a meeting. */
export const PARTICIPANT_ROLES = ["firm", "client", "opposing_counsel", "other"] as const;
export type ParticipantRole = (typeof PARTICIPANT_ROLES)[number];
export const PARTICIPANT_ROLE_LABEL: Record<ParticipantRole, string> = { firm: "Firm", client: "Client", opposing_counsel: "Opposing counsel", other: "Other" };

export function isParticipantRole(raw: unknown): raw is ParticipantRole {
  return typeof raw === "string" && (PARTICIPANT_ROLES as readonly string[]).includes(raw);
}

/** Someone's role as the page shows it: what was said, else a member is the firm's and a guest says nothing. */
export function roleOf(p: { role: ParticipantRole | null; userId: string | null }): ParticipantRole | null {
  return p.role ?? (p.userId ? "firm" : null);
}

// ───────────────────────────── Redesign R3: the right panel ─────────────────────────────

/** A follow-up's title: the meeting's, said once. */
export function followUpTitle(title: string): string {
  return (/^follow-up:/i.test(title) ? title : `Follow-up: ${title}`).slice(0, MAX_MEETING_TITLE);
}

/** A follow-up's fields: a week after the meeting, at the same time, for as long. */
export function followUpFields(m: { startsAt: string; endsAt: string }, timeZone: string): { date: string; start: string; end: string } {
  const f = meetingFields(m, timeZone);
  const day = new Date(`${f.date}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + 7);
  return { ...f, date: day.toISOString().slice(0, 10) };
}

/** Docs keeps a title to 200 characters. */
const MAX_MEMO_TITLE = 200;

export interface MemoInput {
  title: string;
  /** When and how, as the page says it: "Dec 22, 2026 · 2:00 – 2:44 PM · Zoom · 44 min". */
  when: string;
  /** What it's filed under: the matter, else the client. */
  filed: string;
  author: string;
  /** Each person, with their role where it's known: "Rhea Bell (Client)". */
  people: string[];
  /** The author's shared notes, and colleagues' under their names; never anyone's private notes. */
  notes: { doc: object | null; body: string } | null;
  team: { by: string; doc: object | null; body: string }[];
  tasks: { title: string; detail: string }[];
}

const bold = (text: string) => ({ type: "text", text, marks: [{ type: "bold" }] });
const line = (label: string, value: string) => ({ type: "paragraph", content: [bold(`${label}: `), { type: "text", text: value }] });
const heading = (text: string) => ({ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text }] });

/** A note's blocks: what the notepad saved, else its words a line at a time; nothing when it's empty. */
export function noteBlocks(note: { doc: object | null; body: string }): object[] {
  const content = (note.doc as { content?: unknown } | null)?.content;
  if (Array.isArray(content) && note.body.trim()) return content as object[];
  return note.body.trim() ? textBlocks(note.body.trim()) : [];
}

/**
 * A meeting as a memo to file, in Docs' own blocks: the privilege line, who wrote it and what it's about, the people,
 * the notes (the author's, then each colleague's under their name) and the action items. Private notes never go in.
 */
export function memoToFile(m: MemoInput): { title: string; content: { type: "doc"; content: object[] } } {
  const content: object[] = [
    { type: "paragraph", content: [bold("Privileged and confidential · Attorney work product")] },
    line("To", "File"),
    line("From", m.author),
    line("Re", m.filed === m.title ? m.title : `${m.filed}: ${m.title}`),
    line("Meeting", m.when),
  ];
  if (m.people.length) content.push(line("People", m.people.join(", ")));
  const own = m.notes ? noteBlocks(m.notes) : [];
  content.push(heading("Notes"), ...(own.length ? own : [{ type: "paragraph", content: [{ type: "text", text: "No notes were taken." }] }]));
  for (const note of m.team) {
    const blocks = noteBlocks(note);
    if (blocks.length) content.push(heading(`${note.by}'s notes`), ...blocks);
  }
  if (m.tasks.length) {
    content.push(heading("Action items"), {
      type: "bulletList",
      content: m.tasks.map((t) => ({ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: `${t.title} (${t.detail})` }] }] })),
    });
  }
  return { title: `Memo to file: ${m.title}`.slice(0, MAX_MEMO_TITLE), content: { type: "doc", content } };
}
