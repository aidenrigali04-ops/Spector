"use client";

import { meetingFields, meetingView, type MeetingState } from "@spector/core/meetings";
import { eventWhen, exactTime, zonedParts } from "@spector/core";
import { ArrowLeft, Pencil } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { setTaskDone } from "@/app/(paper)/(app)/clients/task-actions";
import { setMeetingState, updateMeeting } from "@/app/(paper)/(app)/meetings/actions";
import { useShell } from "@/components/shell/shell-context";
import { cardHref } from "@/components/calendar/occurrence";
import { Badge, Button, Callout, Dialog } from "@/components/ui";
import type { MeetingDetail } from "@/server/meetings/queries";
import { MeetingForm } from "./meeting-form";
import { NotesEditor } from "./notes-editor";
import { PeopleSection } from "./people-section";

/**
 * One meeting, as Granola opens it: its title and time, what it's filed to, and a notepad. Its organizer edits the
 * details and says whether it happened; a scheduled meeting whose time has passed asks, since time passing never
 * makes it attended. Colleagues' shared notes sit under the person's own; their private notes never reach here.
 */
export function MeetingPage({
  meeting: m,
  now,
  viewerId,
  members,
}: {
  meeting: MeetingDetail;
  now: string;
  viewerId: string;
  members: { id: string; name: string }[];
}) {
  const [editing, setEditing] = useState(false);
  const { notify } = useShell();
  // A move to another client or matter waits on this question's answer (slice 3).
  const [asking, setAsking] = useState<((yes: boolean) => void) | null>(null);
  const confirmMove = () => new Promise<boolean>((resolve) => setAsking(() => resolve));
  const answer = (yes: boolean) => {
    asking?.(yes);
    setAsking(null);
  };
  const view = meetingView(m, new Date(now));
  const mine = m.notes.find((n) => n.author.id === viewerId) ?? null;
  const shared = m.notes.filter((n) => n.author.id !== viewerId);
  const filed = [m.client?.name, m.matter?.name].filter(Boolean).join(" · ");

  return (
    <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[760px] px-4 pt-4 pb-16 md:px-8">
        <Link href={view === "upcoming" ? "/meetings" : `/meetings?view=${view}`} className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
          <ArrowLeft aria-hidden className="size-4" />
          Meetings
        </Link>
        {editing ? (
          <div className="mt-4 rounded-lg border border-line bg-card p-4">
            <h1 className="mb-4 text-lg font-semibold text-ink">Edit meeting</h1>
            <MeetingForm
              submitLabel="Save"
              draft={{
                title: m.title,
                ...meetingFields(m, m.timeZone),
                timeZone: m.timeZone,
                matter: m.matter && m.client ? { id: m.matter.id, name: m.matter.name, clientName: m.client.name } : null,
                client: m.matter ? null : m.client,
              }}
              onCancel={() => setEditing(false)}
              onSave={async (input) => {
                let r = await updateMeeting(m.id, input);
                if (!r.ok && r.confirmMove) {
                  if (!(await confirmMove())) return { ok: false, field: "link", message: "Not moved. Confirm the move, or choose where it was filed." };
                  r = await updateMeeting(m.id, input, { moveConfirmed: true });
                }
                if (r.ok) setEditing(false);
                return r;
              }}
            />
          </div>
        ) : (
          <header className="mt-4">
            <div className="flex items-start gap-3">
              <h1 className="min-w-0 flex-1 text-2xl font-semibold text-ink">{m.title}</h1>
              {m.mine ? (
                <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
                  <Pencil aria-hidden className="size-4" />
                  Edit
                </Button>
              ) : null}
            </div>
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
              <dt className="text-muted">When</dt>
              <dd className="text-ink">
                {eventWhen({ allDay: false, startsAt: m.startsAt, endsAt: m.endsAt, startDate: null, endDate: null }, m.timeZone)}
              </dd>
              <dt className="text-muted">Filed to</dt>
              <dd className="text-ink">
                {m.matter ? (
                  <Link className="hover:underline" href={`/matters/${m.matter.id}`}>
                    {filed}
                  </Link>
                ) : m.client ? (
                  <Link className="hover:underline" href={`/clients/${m.client.id}`}>
                    {filed}
                  </Link>
                ) : (
                  <span className="text-muted">Not filed to a client</span>
                )}
              </dd>
              <dt className="text-muted">Organizer</dt>
              <dd className="text-ink">{m.organizer.name}</dd>
              {m.event ? (
                <>
                  <dt className="text-muted">Calendar</dt>
                  <dd>
                    <Link
                      className="text-cta-ink hover:underline"
                      prefetch={false}
                      href={cardHref(
                        { id: m.event.id, seriesId: m.event.occurrence ? m.event.id : null, occurrence: m.event.occurrence },
                        zonedParts(new Date(m.startsAt), m.timeZone).date,
                        { home: "week" },
                      )}
                    >
                      Open the event
                    </Link>
                  </dd>
                </>
              ) : null}
            </dl>
          </header>
        )}

        <StateBar meeting={m} view={view} />

        <Dialog
          open={asking !== null}
          onOpenChange={(open) => (open ? null : answer(false))}
          title="Move this meeting?"
          description="Its notes shared with the matter go with it. People who can't open the new client or matter lose this meeting; people who can, gain it."
          footer={
            <>
              <Button variant="secondary" onClick={() => answer(false)}>
                Cancel
              </Button>
              <Button variant="primary" onClick={() => answer(true)}>
                Move meeting
              </Button>
            </>
          }
        />

        <PeopleSection
          meetingId={m.id}
          participants={m.participants}
          organizer={m.mine}
          viewerId={viewerId}
          started={Date.parse(m.startsAt) <= Date.parse(now)}
          timeZone={m.timeZone}
          members={members}
        />

        <NotesEditor meetingId={m.id} note={mine} members={members} viewerId={viewerId} timeZone={m.timeZone} onTaskMade={notify} />

        <ActionItems tasks={m.tasks} timeZone={m.timeZone} />

        {shared.length ? (
          <section aria-labelledby="shared-notes" className="mt-10">
            <h2 id="shared-notes" className="text-sm font-semibold text-ink">
              Shared notes from others
            </h2>
            <ul className="mt-3 space-y-4">
              {shared.map((n) => (
                <li key={n.id} className="rounded-lg border border-line bg-card px-4 py-3">
                  <p className="text-xs text-muted">
                    {n.author.name} · edited {exactTime(new Date(n.updatedAt), m.timeZone)}
                  </p>
                  <p className="mt-2 text-[15px] leading-7 whitespace-pre-wrap text-ink">{n.body || <span className="text-muted">No notes yet.</span>}</p>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </div>
  );
}

/** Where the meeting stands, and, for its organizer, the buttons that change it. */
function StateBar({ meeting: m, view }: { meeting: MeetingDetail; view: ReturnType<typeof meetingView> }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const to = (state: MeetingState) =>
    start(async () => {
      const r = await setMeetingState(m.id, state);
      setError(r.ok ? null : r.message);
    });
  const busy = pending || undefined;

  let body: React.ReactNode;
  if (m.state === "completed") {
    body = (
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <Badge tone="ok">Completed</Badge>
        <span className="min-w-0 flex-1 text-muted">
          {m.completedBy ? `Marked by ${m.completedBy.name}` : null}
          {m.completedAt ? ` on ${exactTime(new Date(m.completedAt), m.timeZone)}` : null}
        </span>
        {m.mine ? (
          <Button size="sm" variant="ghost" aria-busy={busy} onClick={() => to("scheduled")}>
            Reopen
          </Button>
        ) : null}
      </div>
    );
  } else if (m.state === "canceled") {
    body = (
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <Badge tone="neutral">Canceled</Badge>
        <span className="min-w-0 flex-1" />
        {m.mine ? (
          <Button size="sm" variant="ghost" aria-busy={busy} onClick={() => to("scheduled")}>
            Restore
          </Button>
        ) : null}
      </div>
    );
  } else if (view === "review") {
    body = (
      <Callout tone="warn" title="Did this meeting happen?">
        <p>Its time has passed. A scheduled meeting isn&apos;t counted as held until someone confirms it.</p>
        {m.mine ? (
          <div className="mt-3 flex gap-2">
            <Button size="sm" variant="primary" aria-busy={busy} onClick={() => to("completed")}>
              Mark completed
            </Button>
            <Button size="sm" variant="secondary" aria-busy={busy} onClick={() => to("canceled")}>
              It didn&apos;t happen
            </Button>
          </div>
        ) : (
          <p className="mt-1">{m.organizer.name} can mark it completed.</p>
        )}
      </Callout>
    );
  } else if (m.mine) {
    body = (
      <div className="flex justify-end">
        <Button size="sm" variant="ghost" aria-busy={busy} onClick={() => to("canceled")}>
          Cancel meeting
        </Button>
      </div>
    );
  } else {
    return null;
  }
  return (
    <div className="mt-5">
      {body}
      {error ? (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Tasks made from the notes (slice 4): each with its owner, due day and the words it came from; checked off here too. */
function ActionItems({ tasks, timeZone }: { tasks: MeetingDetail["tasks"]; timeZone: string }) {
  const [pending, start] = useTransition();
  const [failed, setFailed] = useState<string | null>(null);
  if (!tasks.length) return null;
  return (
    <section aria-labelledby="action-items" className="mt-10" aria-busy={pending || undefined}>
      <h2 id="action-items" className="text-sm font-semibold text-ink">
        Action items
      </h2>
      <ul className="mt-3 divide-y divide-line rounded-lg border border-line bg-card">
        {tasks.map((t) => (
          <li key={t.id} className="flex items-start gap-3 px-4 py-3">
            <input
              type="checkbox"
              className="mt-1 size-4 accent-[var(--color-cta)]"
              checked={t.done}
              aria-label={`${t.done ? "Mark not done" : "Mark done"}: ${t.title}`}
              onChange={(e) =>
                start(async () => {
                  const r = await setTaskDone(t.id, e.target.checked);
                  setFailed(r.ok ? null : r.message);
                })
              }
            />
            <div className="min-w-0 flex-1">
              <p className={t.done ? "text-sm text-muted line-through" : "text-sm text-ink"}>{t.title}</p>
              <p className="mt-0.5 text-xs text-muted">
                {t.owner}
                {t.dueAt ? `, due ${exactTime(new Date(t.dueAt), timeZone)}` : ""}
              </p>
              <p className="mt-1 truncate text-xs text-ink-2">“{t.fromText}”</p>
            </div>
            {t.commitment === "client" ? <Badge tone="blue">Client&apos;s promise</Badge> : null}
          </li>
        ))}
      </ul>
      {failed ? (
        <p role="alert" className="mt-1 text-xs text-danger">
          {failed}
        </p>
      ) : null}
    </section>
  );
}
