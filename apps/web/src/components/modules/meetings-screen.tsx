import { Clock3, Flag, Mic, ShieldCheck, Sparkles, SquareCheck } from "lucide-react";
import { MEETING } from "./sample-data";
import { Avatar, InertButton, ListRow, ModuleScreen, PageHeader, Panel, StatusTag } from "./shared";

export const CONSENT_LINE = "Recording starts only after everyone agrees.";

/** Meetings: a recorded call's notes, action items and suggested time entry, filed to its matter. */
export function MeetingsScreen() {
  const m = MEETING;
  return (
    <ModuleScreen>
      <PageHeader title="Meetings" purpose="Notes, tasks and time from your calls, filed to the matter." action="New recording" icon={Mic} />

      <p className="flex items-start gap-2 text-small">
        <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />
        <span>
          {CONSENT_LINE} <span className="text-muted-foreground">Every participant is asked first.</span>
        </span>
      </p>

      <Panel title={m.title} description={`${m.matter} · ${m.when} · ${m.length}`}>
        <div className="flex flex-col gap-4">
          <ul aria-label="People" className="flex flex-wrap gap-4">
            {m.people.map((p) => (
              <li key={p.name} className="flex items-center gap-2">
                <Avatar person={p} />
                <span className="flex flex-col">
                  <span className="text-small">{p.name}</span>
                  <span className="text-caption text-muted-foreground">{p.role}</span>
                </span>
              </li>
            ))}
          </ul>
          <div className="flex flex-col items-start gap-1 @xl:flex-row @xl:items-center @xl:gap-2">
            <StatusTag tone="good" icon={ShieldCheck} label="Consent on file" />
            <span className="text-caption text-muted-foreground">{m.consent}</span>
          </div>
        </div>
      </Panel>

      <div className="grid gap-6 @4xl:grid-cols-[minmax(0,1fr)_22rem]">
        <Panel title="Notes" description="Your notes, with points added from the transcript marked.">
          <ul className="flex flex-col gap-3">
            {m.notes.map((n) => (
              <li key={n.text} className="flex items-start gap-2 text-body">
                <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-muted-foreground" />
                <span className="min-w-0">
                  {n.text}
                  {n.fromTranscript ? (
                    <span className="ml-2 inline-flex items-center gap-1 text-caption text-muted-foreground">
                      <Sparkles aria-hidden className="size-3" />
                      From the transcript
                    </span>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        </Panel>

        <div className="flex min-w-0 flex-col gap-6">
          <Panel title="Action items">
            <ul className="flex flex-col">
              {m.actions.map((a) => (
                <ListRow
                  key={a.task}
                  lead={<SquareCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
                  title={a.task}
                  detail={`${a.owner.name} · Due ${a.due}`}
                />
              ))}
              <ListRow
                lead={<Flag aria-hidden className="mt-0.5 size-4 shrink-0 text-status-review-fg" />}
                title={m.deadline.what}
                detail={`Deadline · ${m.deadline.when} · Added to the calendar`}
              />
            </ul>
          </Panel>

          <Panel title="Suggested time entry" description="Billed only after you approve it.">
            <div className="flex flex-col gap-4">
              <div className="flex items-start gap-3">
                <Clock3 aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <div className="flex min-w-0 flex-col gap-1">
                  <p className="text-small font-medium">
                    {m.timeEntry.hours} hours · {m.timeEntry.who.name}
                  </p>
                  <p className="text-small text-muted-foreground">{m.timeEntry.description}</p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <InertButton size="sm" variant="secondary">
                  Approve
                </InertButton>
                <InertButton size="sm" variant="ghost">
                  Edit
                </InertButton>
              </div>
            </div>
          </Panel>
        </div>
      </div>
    </ModuleScreen>
  );
}
