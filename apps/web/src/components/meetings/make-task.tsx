"use client";

import { addDays, shortDay, zonedParts, zonedTime } from "@spector/core";
import { useState, useTransition } from "react";
import { makeTaskFromNote, type ActionItem } from "@/app/(paper)/(app)/meetings/actions";
import { Button, Dialog, Field, Input, Segmented, Select } from "@/components/ui";

/*
 * Making a task from words in a meeting's notes (M7, slice 4): the words, a title from them, who does it, when it's
 * due, and whether it's the firm's to do or a promise the client made. The task is on the meeting's client and matter,
 * so on its owner's calendar. The same words twice give back the task already made; a task like it already on the
 * matter is offered to link instead.
 */

/** A task's due time when only the day is chosen, on the firm's clocks, as the task sheet's "Tomorrow" is. */
const DUE_TIME = "09:00";

export function MakeTask({
  meetingId,
  noteId,
  text,
  proposed,
  members,
  viewerId,
  timeZone,
  onClose,
  onMade,
}: {
  meetingId: string;
  /** The note the words are from, once it's saved. */
  noteId: string | null;
  text: string;
  /** What Spector read in them, to be checked here before it's a task. What the notes don't say is null. */
  proposed?: { title: string; ownerId: string | null; day: string | null; commitment: "firm" | "client" };
  members: { id: string; name: string }[];
  viewerId: string;
  timeZone: string;
  onClose: () => void;
  onMade: (message: string) => void;
}) {
  const today = zonedParts(new Date(), timeZone).date;
  const [title, setTitle] = useState(() => proposed?.title ?? firstLine(text));
  const [assignee, setAssignee] = useState(proposed?.ownerId ?? viewerId);
  const [date, setDate] = useState(() => (proposed ? (proposed.day && proposed.day >= today ? proposed.day : "") : addDays(today, 1)));
  const [commitment, setCommitment] = useState<"firm" | "client">(proposed?.commitment ?? "firm");
  const [error, setError] = useState<{ field?: "title" | "dueAt"; message: string } | null>(null);
  const [found, setFound] = useState<{ kind: "existing" | "similar"; item: ActionItem } | null>(null);
  const [pending, start] = useTransition();

  const send = (extra: { linkTo?: string; anyway?: boolean } = {}) =>
    start(async () => {
      const r = await makeTaskFromNote({
        meetingId,
        noteId,
        text,
        title,
        assigneeId: assignee,
        dueAt: date ? zonedTime(date, DUE_TIME, timeZone) : "",
        commitment,
        ...extra,
      });
      if (r.ok) {
        onMade(extra.linkTo ? "Task linked to these words" : "Task made");
        onClose();
        return;
      }
      if (r.existing) setFound({ kind: "existing", item: r.existing });
      else if (r.similar) setFound({ kind: "similar", item: r.similar });
      else setError({ field: r.field, message: r.message });
    });

  return (
    <Dialog
      open
      onOpenChange={(open) => (open ? null : onClose())}
      title="Make a task"
      description="Everyone who can open this meeting's matter will see it, with the words it came from."
      footer={
        found ? (
          <>
            <Button variant="ghost" onClick={onClose}>
              {found.kind === "existing" ? "Done" : "Cancel"}
            </Button>
            {found.kind === "similar" ? (
              <>
                <Button variant="secondary" onClick={() => send({ anyway: true })} aria-busy={pending || undefined}>
                  Make a new task
                </Button>
                <Button variant="primary" onClick={() => send({ linkTo: found.item.id })} aria-busy={pending || undefined}>
                  Link it
                </Button>
              </>
            ) : null}
          </>
        ) : (
          <>
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => send()} aria-busy={pending || undefined}>
              Make task
            </Button>
          </>
        )
      }
    >
      <blockquote className="mb-4 border-l-2 border-line-ink pl-3 text-sm whitespace-pre-line text-ink-2">{text}</blockquote>
      {found ? (
        <div role="status" className="rounded-md border border-line bg-surface px-3 py-2.5 text-sm text-ink">
          <p className="font-medium">{found.kind === "existing" ? "These words are already a task." : "A task like this is already on the matter."}</p>
          <p className="mt-1 text-ink-2">
            {found.item.title}: {found.item.owner}
            {found.item.dueAt ? `, due ${shortDay(zonedParts(new Date(found.item.dueAt), timeZone).date)}` : ""}
            {found.item.done ? " (done)" : ""}
          </p>
          {found.kind === "similar" ? <p className="mt-1 text-xs text-muted">Link it to these words, or make a new one anyway.</p> : null}
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <Field label="Title" error={error?.field === "title" ? error.message : undefined}>
            {(f) => <Input id={f.id} aria-describedby={f.describedBy} invalid={f.invalid} value={title} onChange={(e) => setTitle(e.target.value)} />}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Owner">{(f) => <Select id={f.id} value={assignee} onValueChange={setAssignee} options={members.map((m) => ({ value: m.id, label: m.name }))} />}</Field>
            <Field label="Due" error={error?.field === "dueAt" ? error.message : undefined}>
              {(f) => <Input id={f.id} aria-describedby={f.describedBy} invalid={f.invalid} type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} />}
            </Field>
          </div>
          <Segmented<"firm" | "client">
            aria-label="Whose is it to do"
            value={commitment}
            onValueChange={setCommitment}
            options={[
              { value: "firm", label: "Ours to do" },
              { value: "client", label: "Client's promise" },
            ]}
          />
        </div>
      )}
      {error && !error.field ? (
        <p role="alert" className="mt-4 text-sm text-danger">
          {error.message}
        </p>
      ) : null}
    </Dialog>
  );
}

/** A title from the words: their first line, up to 300 characters. */
function firstLine(text: string): string {
  const line = text.trim().split(/\n/)[0]!.trim();
  return line.length > 300 ? `${line.slice(0, 299)}…` : line;
}
