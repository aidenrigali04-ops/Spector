"use client";

import {
  PARTICIPANT_ROLE_LABEL,
  PARTICIPANT_ROLES,
  roleOf,
  type ParticipantRole,
  ATTENDANCE_LABEL,
  canRecord,
  CONSENT_PURPOSE_LABEL,
  CONSENT_PURPOSES,
  CONSENT_SCOPE_NOTE,
  consentCount,
  standingLabel,
  type Attendance,
  type ConsentDecision,
  type ConsentPurpose,
  type ConsentStanding,
} from "@spector/core/meetings";
import { exactTime } from "@spector/core";
import { UserPlus, X } from "lucide-react";
import { useState, useTransition } from "react";
import { addParticipant, recordConsent, removeParticipant, setAttendance, setParticipantRole } from "@/app/(paper)/(app)/meetings/actions";
import { Badge, Button, Checkbox, Dialog, Field, IconButton, Input, Segmented, Select, type BadgeTone } from "@/components/ui";
import type { MeetingParticipant } from "@/server/meetings/queries";

const TONE: Record<ConsentStanding["state"], BadgeTone> = { none: "outline", granted: "ok", refused: "danger", withdrawn: "warn" };

/**
 * Who was invited, who attended, and each person's consent. Invited and attended are separate: nobody counts as
 * attended until someone marks them. Consent shows per purpose with its time; no record is no consent, whatever the
 * invitation said. The organizer manages the list; a member marks and records only their own.
 */
export function PeopleSection({
  meetingId,
  participants,
  organizer,
  viewerId,
  started,
  timeZone,
  members,
}: {
  meetingId: string;
  participants: MeetingParticipant[];
  organizer: boolean;
  viewerId: string;
  started: boolean;
  timeZone: string;
  members: { id: string; name: string }[];
}) {
  const invited = participants.filter((p) => p.invited).length;
  const attended = participants.filter((p) => p.attendance === "attended").length;
  const [recording, setRecording] = useState<{ person: MeetingParticipant; purpose: ConsentPurpose } | null>(null);

  return (
    <section aria-labelledby="people" className="mt-8">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 id="people" className="text-sm font-semibold text-ink">
          People
        </h2>
        <p className="text-xs text-muted">
          {invited} invited · {attended} attended
        </p>
      </div>
      {participants.length && !started ? (
        <p className="mt-1 text-xs text-muted" role="status">
          Before the meeting:{" "}
          {CONSENT_PURPOSES.map((p) => `${CONSENT_PURPOSE_LABEL[p]} ${consentCount(participants, p)} of ${participants.length}`).join(" · ")} agreed.
        </p>
      ) : null}

      {participants.length ? (
        <ul className="mt-3 divide-y divide-line rounded-lg border border-line bg-card">
          {participants.map((p) => (
            <Person
              key={p.id}
              person={p}
              organizer={organizer}
              self={p.userId === viewerId}
              timeZone={timeZone}
              onRecord={(purpose) => setRecording({ person: p, purpose })}
            />
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-muted">No one added yet.</p>
      )}

      {organizer ? <AddPerson meetingId={meetingId} started={started} members={members.filter((m) => !participants.some((p) => p.userId === m.id))} /> : null}

      {recording ? <RecordConsent key={`${recording.person.id}-${recording.purpose}`} {...recording} timeZone={timeZone} onClose={() => setRecording(null)} /> : null}
    </section>
  );
}

function Person({
  person: p,
  organizer,
  self,
  timeZone,
  onRecord,
}: {
  person: MeetingParticipant;
  organizer: boolean;
  self: boolean;
  timeZone: string;
  onRecord: (purpose: ConsentPurpose) => void;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const canMark = organizer || self;
  const run = (fn: () => Promise<{ ok: true } | { ok: false; message: string }>) =>
    start(async () => {
      const r = await fn();
      setError(r.ok ? null : r.message);
    });

  return (
    <li className="px-4 py-3" aria-busy={pending || undefined}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-ink">
            {p.name}
            {self ? <span className="font-normal text-muted"> (you)</span> : null}
          </p>
          <p className="truncate text-xs text-muted">
            {p.email ?? (p.userId ? "Firm member" : "Guest")}
            {p.invited ? " · Invited" : " · Joined late, not invited"}
          </p>
        </div>
        <RoleOf person={p} organizer={organizer} onChange={(role) => run(() => setParticipantRole(p.id, role))} />
        {canMark ? (
          <Segmented<Attendance>
            size="sm"
            aria-label={`Did ${p.name} attend?`}
            value={p.attendance}
            onValueChange={(v) => run(() => setAttendance(p.id, v))}
            options={[
              { value: "unknown", label: "Not marked" },
              { value: "attended", label: "Attended" },
              { value: "absent", label: "Didn't attend" },
            ]}
          />
        ) : (
          <Badge tone={p.attendance === "attended" ? "ok" : "outline"}>{ATTENDANCE_LABEL[p.attendance]}</Badge>
        )}
        {organizer ? (
          <IconButton label={`Remove ${p.name}`} size="sm" onClick={() => run(() => removeParticipant(p.id))}>
            <X />
          </IconButton>
        ) : null}
      </div>
      {p.attendance !== "unknown" && p.attendanceMarkedAt ? (
        <p className="mt-1 text-xs text-muted">
          {p.attendanceSource === "self" ? "Said by them" : `Marked by ${p.attendanceMarkedBy ?? "the organizer"}`}, {exactTime(new Date(p.attendanceMarkedAt), timeZone)}
        </p>
      ) : null}
      <div className="mt-2 flex flex-wrap gap-2" aria-label={`${p.name}'s consent`}>
        {CONSENT_PURPOSES.map((purpose) => {
          const s = p.consent[purpose];
          const label = `${CONSENT_PURPOSE_LABEL[purpose]}: ${standingLabel(s, timeZone)}`;
          return canMark ? (
            <button
              key={purpose}
              type="button"
              onClick={() => onRecord(purpose)}
              className="rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta"
              aria-label={`${label}. Record a decision`}
            >
              <Badge tone={TONE[s.state]}>{label}</Badge>
            </button>
          ) : (
            <Badge key={purpose} tone={TONE[s.state]}>
              {label}
            </Badge>
          );
        })}
      </div>
      {error ? (
        <p role="alert" className="mt-1 text-xs text-danger">
          {error}
        </p>
      ) : null}
    </li>
  );
}

/** A local date-time field's value for `at` on `timeZone`'s clocks: YYYY-MM-DDTHH:mm. */
function localValue(at: Date, timeZone: string): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(at)
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** The instant a local date-time field names on `timeZone`'s clocks. */
function fromLocal(value: string, timeZone: string): string {
  const guess = Date.parse(`${value}:00Z`);
  const shown = Date.parse(`${localValue(new Date(guess), timeZone)}:00Z`);
  return new Date(guess - (shown - guess)).toISOString();
}

function RecordConsent({
  person,
  purpose,
  timeZone,
  onClose,
}: {
  person: MeetingParticipant;
  purpose: ConsentPurpose;
  timeZone: string;
  onClose: () => void;
}) {
  const standing = person.consent[purpose];
  const [decision, setDecision] = useState<ConsentDecision>(standing.state === "granted" ? "withdrawn" : "granted");
  const [when, setWhen] = useState(() => localValue(new Date(), timeZone));
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const history = person.history.filter((h) => h.purpose === purpose);
  const options: { value: ConsentDecision; label: string }[] = [
    { value: "granted", label: "Agreed" },
    { value: "refused", label: "Refused" },
    ...(canRecord(standing, "withdrawn") ? [{ value: "withdrawn" as const, label: "Withdrew" }] : []),
  ];

  const save = () =>
    start(async () => {
      const r = await recordConsent({ participantId: person.id, purpose, decision, decidedAt: fromLocal(when, timeZone) });
      if (r.ok) onClose();
      else setError(r.message);
    });

  return (
    <Dialog
      open
      onOpenChange={(o) => (o ? null : onClose())}
      title={`${CONSENT_PURPOSE_LABEL[purpose]} consent: ${person.name}`}
      description={CONSENT_SCOPE_NOTE}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={save} aria-busy={pending || undefined}>
            Record decision
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-ink">Now: {standingLabel(standing, timeZone)}</p>
        <Segmented<ConsentDecision> aria-label="What they decided" value={decision} onValueChange={setDecision} options={options} />
        <Field label="When they decided" error={error ?? undefined}>
          {(f) => <Input id={f.id} aria-describedby={f.describedBy} invalid={f.invalid} type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} />}
        </Field>
        {history.length ? (
          <div>
            <h3 className="text-xs font-medium text-muted">Record</h3>
            <ol className="mt-1 space-y-0.5 text-xs text-ink-2">
              {history.map((h, i) => (
                <li key={i}>
                  {h.decision === "granted" ? "Agreed" : h.decision === "refused" ? "Refused" : "Withdrew"} {exactTime(new Date(h.decidedAt), timeZone)} · notice {h.noticeVersion} · recorded by{" "}
                  {h.recordedByName}
                </li>
              ))}
            </ol>
          </div>
        ) : null}
      </div>
    </Dialog>
  );
}

function AddPerson({ meetingId, started, members }: { meetingId: string; started: boolean; members: { id: string; name: string }[] }) {
  const [kind, setKind] = useState<"member" | "guest">("guest");
  const [userId, setUserId] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  // Someone added after the meeting starts joined late: they weren't invited.
  const [late, setLate] = useState(started);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const add = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      const r = await addParticipant(meetingId, kind === "member" ? { kind, userId, invited: !late } : { kind, name, email, invited: !late });
      if (r.ok) {
        setUserId("");
        setName("");
        setEmail("");
        setError(null);
      } else setError(r.message);
    });
  };

  return (
    <form onSubmit={add} className="mt-3 rounded-lg border border-dashed border-line-ink p-3" aria-label="Add a person">
      <div className="flex flex-wrap items-end gap-3">
        <Segmented<"member" | "guest">
          size="sm"
          aria-label="Who to add"
          value={kind}
          onValueChange={setKind}
          options={[
            { value: "guest", label: "Guest" },
            { value: "member", label: "Firm member" },
          ]}
        />
        {kind === "member" ? (
          <div className="min-w-48 flex-1">
            <Select aria-label="Firm member" placeholder="Choose a member" value={userId} onValueChange={setUserId} options={members.map((m) => ({ value: m.id, label: m.name }))} />
          </div>
        ) : (
          <>
            <Input aria-label="Name" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} className="min-w-40 flex-1" />
            <Input aria-label="Email" placeholder="Email (optional)" type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="min-w-48 flex-1" />
          </>
        )}
        <Button type="submit" size="sm" aria-busy={pending || undefined}>
          <UserPlus aria-hidden className="size-4" />
          Add
        </Button>
      </div>
      <label className="mt-2 flex items-center gap-2 text-xs text-muted">
        <Checkbox checked={late} onCheckedChange={(c) => setLate(c === true)} />
        Joined late (wasn&apos;t invited)
      </label>
      {error ? (
        <p role="alert" className="mt-1 text-xs text-danger">
          {error}
        </p>
      ) : null}
    </form>
  );
}

/**
 * Who someone is in the meeting (R2): the firm, the client, opposing counsel or someone else. Its organizer says it;
 * everyone else sees it. A member reads as the firm's until someone says otherwise.
 */
function RoleOf({ person: p, organizer, onChange }: { person: MeetingParticipant; organizer: boolean; onChange: (role: ParticipantRole) => void }) {
  const role = roleOf(p);
  if (organizer) {
    return (
      <Select
        aria-label={`${p.name}'s role`}
        placeholder="Role"
        value={role ?? ""}
        onValueChange={(v) => onChange(v as ParticipantRole)}
        options={PARTICIPANT_ROLES.map((r) => ({ value: r, label: PARTICIPANT_ROLE_LABEL[r] }))}
        className="w-44"
      />
    );
  }
  if (!role) return null;
  return <Badge tone={role === "opposing_counsel" ? "warn" : role === "client" ? "blue" : "neutral"}>{PARTICIPANT_ROLE_LABEL[role]}</Badge>;
}

