"use client";

import {
  consentCount,
  isMeetingTemplate,
  lengthLabel,
  MEETING_TEMPLATE,
  MEETING_TEMPLATES,
  meetingFields,
  meetingView,
  templateBlocks,
  type MeetingState,
  type MeetingTemplate,
  type NoteLink,
} from "@spector/core/meetings";
import { exactTime, timeRange, zonedParts } from "@spector/core";
import type { Editor, JSONContent } from "@tiptap/react";
import { ArrowLeft, CalendarDays, ChevronDown, LayoutTemplate, Pencil } from "lucide-react";
import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { flushSync } from "react-dom";
import { setTaskDone } from "@/app/(paper)/(app)/clients/task-actions";
import { setMeetingState, setMeetingTemplate, updateMeeting } from "@/app/(paper)/(app)/meetings/actions";
import { useShell } from "@/components/shell/shell-context";
import { cardHref } from "@/components/calendar/occurrence";
import { ViewOnlyBanner } from "@/components/crm/view-only-banner";
import { goToPassage } from "@/components/docs/go-to-passage";
import { NotesBody } from "@/components/docs/notes-body";
import { Badge, Button, Callout, Dialog, Menu, MenuContent, MenuItem, MenuLabel, MenuTrigger } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { MeetingDetail } from "@/server/meetings/queries";
import type { MeetingSharing } from "@/server/meetings/share";
import { addToNote } from "./add-to-note";
import { MeetingForm } from "./meeting-form";
import { MeetingPanel } from "./meeting-panel";
import type { MeetingAi, NotesOnPage } from "./meeting-spector";
import { noteContent, NotesEditor } from "./notes-editor";
import { PeopleSection } from "./people-section";

const NO_AI: MeetingAi = { read: false, tasks: false, recap: false };

/**
 * One meeting, as Granola opens it (redesign R2): a big title over a row of chips (when and how, the matter, the
 * people, their consent, Privileged, the template), then the notepad in the Docs editor and a private block. A pill
 * at the bottom switches between the person's notes and the team's, and inserts a template's headings. Its
 * organizer edits the details and says whether it happened; time passing never makes it attended.
 */
export function MeetingPage({
  meeting: m,
  sharing = null,
  recordsTime = false,
  ai = NO_AI,
  now,
  viewerId,
  members,
}: {
  meeting: MeetingDetail;
  sharing?: MeetingSharing | null;
  /** Staff record no time, so logging it isn't offered to them. */
  recordsTime?: boolean;
  ai?: MeetingAi;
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
  const mine = m.notes.filter((n) => n.author.id === viewerId);
  const shared = mine.find((n) => n.visibility === "matter") ?? null;
  // The one in the notepad. Two tabs can each have started one: the other is read with the team's.
  const [open, setOpen] = useState(shared?.id ?? null);
  const team = m.notes.filter((n) => n.visibility === "matter" && n.id !== open);
  // Somebody who can only look at its matter reads the team's notes first; what they write is private.
  const readOnly = m.viewOnly !== null;
  const [showing, setShowing] = useState<"mine" | "team">(readOnly && team.length ? "team" : "mine");
  /** The editors on the page: the person's two notes, and the team's by the note's id while they're showing. */
  const editors = useRef(new Map<string, Editor>());
  const editorOf = (key: string) => {
    const editor = editors.current.get(key);
    return editor && !editor.isDestroyed ? editor : null;
  };
  const saves = useRef<() => Promise<boolean>>(null);
  /** A line of the team's notes to show, once their editor is there. */
  const wanted = useRef<NoteLink | null>(null);
  const notes: NotesOnPage = {
    settle: async () => (await saves.current?.()) ?? true,
    goTo: (line) => {
      const team = line.note !== open;
      // Its note has to be on the page before it can be scrolled to.
      flushSync(() => setShowing(team ? "team" : "mine"));
      const editor = editorOf(team ? line.note : "matter");
      if (editor) return goToPassage(editor, line);
      wanted.current = line;
      return m.notes.some((n) => n.id === line.note);
    },
    add: (note, blocks) => {
      const editor = editorOf(note);
      if (!editor) return "failed";
      flushSync(() => setShowing("mine"));
      return addToNote(editor, blocks);
    },
  };
  const [template, setTemplate] = useState<MeetingTemplate | null>(m.template);

  const useTemplate = async (t: MeetingTemplate) => {
    setShowing("mine");
    const editor = editorOf("matter");
    if (editor) {
      const blocks = templateBlocks(t) as JSONContent[];
      if (editor.isEmpty) editor.chain().setContent({ type: "doc", content: blocks }, { emitUpdate: true }).focus("end").run();
      else editor.chain().focus("end").insertContent(blocks).run();
    }
    if (m.mine) {
      setTemplate(t);
      const r = await setMeetingTemplate(m.id, t);
      if (!r.ok) notify(r.message);
    }
  };

  const panel = { meeting: m, sharing, recordsTime, ai, notes, viewerId, members, now, confirmMove };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-12 shrink-0 items-center gap-2 border-b border-line px-3 md:px-4">
        <Link href="/meetings" aria-label="Back to Meetings" className="grid size-8 place-items-center rounded-md text-muted hover:bg-surface hover:text-ink">
          <ArrowLeft aria-hidden className="size-4" />
        </Link>
        <span className="min-w-0 flex-1 truncate text-[13px] text-muted">{m.matter?.name ?? m.client?.name ?? "Meetings"}</span>
        {m.event ? (
          <Link
            className="hidden text-[13px] text-cta-ink hover:underline sm:inline"
            prefetch={false}
            href={cardHref(
              { id: m.event.id, seriesId: m.event.occurrence ? m.event.id : null, occurrence: m.event.occurrence },
              zonedParts(new Date(m.startsAt), m.timeZone).date,
              { home: "week" },
            )}
          >
            Open the event
          </Link>
        ) : null}
        {m.mine && !editing ? (
          <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
            <Pencil aria-hidden className="size-4" />
            Edit
          </Button>
        ) : null}
      </div>
      {m.viewOnly ? <ViewOnlyBanner object={m.matter ? "matter" : "client"} {...m.viewOnly} /> : null}
      <div className="flex min-h-0 flex-1">
        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[720px] px-4 pt-6 pb-28 md:px-8 md:pt-8">
          {editing ? (
            <div className="rounded-lg border border-line bg-card p-4">
              <h1 className="mb-4 text-lg font-semibold text-ink">Edit meeting</h1>
              <MeetingForm
                submitLabel="Save"
                timeFromCalendar={m.timeFromCalendar}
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
            <header>
              <h1 className="text-[28px] leading-9 font-semibold tracking-tight text-ink md:text-[32px] md:leading-10">{m.title}</h1>
              <Chips meeting={m} template={template} onEdit={m.mine ? () => setEditing(true) : undefined} />
            </header>
          )}

          <StateBar meeting={m} view={view} />

          <Dialog
            open={asking !== null}
            onOpenChange={(open) => (open ? null : answer(false))}
            title="Move this meeting?"
            description={`Its notes shared with the matter go with it. People who can't open the new client or matter lose this meeting; people who can, gain it.${sharing?.share && m.client ? ` ${m.client.name} stops seeing it in their portal.` : ""}`}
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

          <div hidden={showing !== "mine"}>
            <NotesEditor
              meetingId={m.id}
              shared={shared}
              personal={mine.find((n) => n.visibility === "private") ?? null}
              members={members}
              viewerId={viewerId}
              timeZone={m.timeZone}
              onTaskMade={notify}
              onEditor={(note, e) => void editors.current.set(note, e)}
              onShared={setOpen}
              saves={saves}
              readOnly={readOnly}
            />
          </div>
          {showing === "team" ? (
            <TeamNotes
              notes={team}
              viewerId={viewerId}
              timeZone={m.timeZone}
              onEditor={(id, e) => {
                editors.current.set(id, e);
                if (wanted.current?.note !== id) return;
                if (!goToPassage(e, wanted.current)) notify("That line isn't in the notes any more.");
                wanted.current = null;
              }}
            />
          ) : null}

          <ActionItems tasks={m.tasks} readOnly={readOnly} timeZone={m.timeZone} />

          <PeopleSection
            meetingId={m.id}
            participants={m.participants}
            organizer={m.mine}
            viewerId={viewerId}
            started={Date.parse(m.startsAt) <= Date.parse(now)}
            timeZone={m.timeZone}
            members={members}
          />

          <MeetingPanel {...panel} className="mt-10 lg:hidden" />
        </div>
      </div>
      <NotesPill showing={showing} onShow={setShowing} team={team.length} template={template} onTemplate={readOnly ? undefined : useTemplate} />
        </div>
        <MeetingPanel
          {...panel}
          className="scroll-quiet hidden w-[320px] shrink-0 overflow-y-auto border-l border-line bg-surface px-3 py-4 lg:flex"
        />
      </div>
    </div>
  );
}

const CHIP = "inline-flex h-[30px] max-w-full items-center gap-1.5 rounded-md border border-line bg-paper px-2.5 text-[13px] text-ink";

/** The row under the title: when and how, the matter, the people, their consent, Privileged and the template. */
function Chips({ meeting: m, template, onEdit }: { meeting: MeetingDetail; template: MeetingTemplate | null; onEdit?: () => void }) {
  const today = zonedParts(new Date(), m.timeZone).date;
  const day = zonedParts(new Date(m.startsAt), m.timeZone).date;
  const when = [
    day === today ? "Today" : exactTime(new Date(m.startsAt), m.timeZone).split(",").slice(0, 2).join(","),
    timeRange(m.startsAt, m.endsAt, m.timeZone),
    m.how,
    lengthLabel(m.startsAt, m.endsAt),
  ]
    .filter(Boolean)
    .join(" · ");
  const people = m.participants.map((p) => p.name.split(" ")[0]);
  const shown = people.slice(0, 3).join(", ") + (people.length > 3 ? ` +${people.length - 3}` : "");
  const agreed = consentCount(m.participants, "transcription");
  return (
    <div role="group" aria-label="Meeting details" className="mt-3 flex flex-wrap gap-1.5">
      {onEdit ? (
        <button type="button" className={cn(CHIP, "hover:bg-surface")} onClick={onEdit} aria-label={`When: ${when}. Edit`}>
          <CalendarDays aria-hidden className="size-3.5 text-muted" />
          <span className="truncate">{when}</span>
        </button>
      ) : (
        <span className={CHIP}>
          <CalendarDays aria-hidden className="size-3.5 text-muted" />
          <span className="truncate">{when}</span>
        </span>
      )}
      {m.matter ? (
        <Link href={`/matters/${m.matter.id}`} className={cn(CHIP, "border-cta/30 bg-cta-soft text-cta-ink hover:underline")}>
          <span className="truncate">{m.matter.name}</span>
        </Link>
      ) : m.client ? (
        <Link href={`/clients/${m.client.id}`} className={cn(CHIP, "hover:underline")}>
          <span className="truncate">{m.client.name}</span>
        </Link>
      ) : onEdit ? (
        <button type="button" className={cn(CHIP, "text-muted hover:bg-surface")} onClick={onEdit}>
          Not filed · File it
        </button>
      ) : (
        <span className={cn(CHIP, "text-muted")}>Not filed</span>
      )}
      <a href="#people" className={cn(CHIP, "hover:bg-surface")}>
        {people.length ? shown : "No one added"}
      </a>
      {people.length ? (
        <a href="#people" className={cn(CHIP, "hover:bg-surface", agreed === people.length ? "text-ok" : "text-ink")}>
          Consent · {agreed} of {people.length}
        </a>
      ) : null}
      <span className={cn(CHIP, "border-ink bg-ink text-paper")} title="Shared notes are marked privileged and confidential.">
        Privileged
      </span>
      {template ? <span className={cn(CHIP, "text-ink-2")}>{MEETING_TEMPLATE[template].label}</span> : null}
    </div>
  );
}

/** The shared notes that aren't in the notepad, read only, each with who wrote it and when. */
function TeamNotes({ notes, viewerId, timeZone, onEditor }: { notes: MeetingDetail["notes"]; viewerId: string; timeZone: string; onEditor: (id: string, editor: Editor) => void }) {
  return (
    <section aria-labelledby="team-notes" className="mt-6">
      <h2 id="team-notes" className="text-sm font-semibold text-ink">
        Team notes
      </h2>
      {notes.length === 0 ? <p className="mt-2 text-sm text-muted">No one else has shared notes on this meeting.</p> : null}
      <ul className="mt-3 space-y-6">
        {notes.map((n) => (
          // Read again when its author has changed it.
          <li key={`${n.id}:${n.revision}`}>
            <p className="text-xs text-muted">
              {n.author.id === viewerId ? "You, in another note" : n.author.name} · edited {exactTime(new Date(n.updatedAt), timeZone)}
            </p>
            <NotesBody label={n.author.id === viewerId ? "Your other notes" : `${n.author.name}'s notes`} content={noteContent(n)} editable={false} onReady={(e) => onEditor(n.id, e)} className="mt-1" />
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The pill at the bottom: whose notes are showing, and a template's headings for the notepad. */
function NotesPill({
  showing,
  onShow,
  team,
  template,
  onTemplate,
}: {
  showing: "mine" | "team";
  onShow: (v: "mine" | "team") => void;
  team: number;
  template: MeetingTemplate | null;
  /** Left out for somebody who can only look: there's no notepad to put the headings in. */
  onTemplate?: (t: MeetingTemplate) => void;
}) {
  const tab = (v: "mine" | "team", label: string) => (
    <button
      type="button"
      aria-pressed={showing === v}
      onClick={() => onShow(v)}
      className={cn("h-9 rounded-full px-3 text-[13px] whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-cta", showing === v ? "bg-cta-soft font-medium text-cta-ink" : "text-muted hover:text-ink")}
    >
      {label}
    </button>
  );
  return (
    <div role="toolbar" aria-label="Notes" className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-0.5 rounded-full border border-line bg-paper p-1 shadow-float md:bottom-5">
      {tab("mine", "My notes")}
      {team ? tab("team", `Team notes · ${team}`) : null}
      {onTemplate ? <TemplateMenu template={template} onTemplate={onTemplate} /> : null}
    </div>
  );
}

function TemplateMenu({ template, onTemplate }: { template: MeetingTemplate | null; onTemplate: (t: MeetingTemplate) => void }) {
  return (
    <>
      <span aria-hidden className="mx-1 h-5 w-px bg-line" />
      <Menu>
        <MenuTrigger className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[13px] whitespace-nowrap text-muted outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-cta">
          <LayoutTemplate aria-hidden className="size-4" />
          {template ? MEETING_TEMPLATE[template].label : "Template"}
          <ChevronDown aria-hidden className="size-3.5" />
        </MenuTrigger>
        <MenuContent align="center" side="top">
          <MenuLabel>Add a template&apos;s headings</MenuLabel>
          {MEETING_TEMPLATES.map((t) => (
            <MenuItem key={t} onSelect={() => isMeetingTemplate(t) && onTemplate(t)}>
              {MEETING_TEMPLATE[t].label}
            </MenuItem>
          ))}
        </MenuContent>
      </Menu>
    </>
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
        ) : m.viewOnly ? null : (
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
function ActionItems({ tasks, readOnly, timeZone }: { tasks: MeetingDetail["tasks"]; readOnly: boolean; timeZone: string }) {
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
              disabled={readOnly}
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
