"use client";

import { MAX_NOTE, NOTE_VISIBILITY, type NoteVisibility } from "@spector/core/meetings";
import { useCallback, useEffect, useRef, useState } from "react";
import { saveNote } from "@/app/(paper)/(app)/meetings/actions";
import { Button, Segmented } from "@/components/ui";
import { MakeTask } from "./make-task";

/** How long typing rests before the notes save. */
const SAVE_DELAY = 800;

type Status = "saved" | "unsaved" | "saving" | "failed";

/**
 * The person's own notes on a meeting, as Granola's notepad: a plain page that saves itself. The first save writes
 * the note and every later one changes that same note, so reopening the meeting shows one record. Private notes
 * are the author's alone; Shared lets everyone who can open the meeting read them.
 */
export function NotesEditor({
  meetingId,
  note,
  members = [],
  viewerId = "",
  timeZone = "UTC",
  onTaskMade,
}: {
  meetingId: string;
  note: { id: string; body: string; visibility: NoteVisibility } | null;
  /** Who a task made from the notes can be for (slice 4); none, and the notes offer no task. */
  members?: { id: string; name: string }[];
  viewerId?: string;
  timeZone?: string;
  onTaskMade?: (message: string) => void;
}) {
  // The words selected in the notes, kept when focus moves on to "Make a task" (slice 4).
  const [selected, setSelected] = useState("");
  const [making, setMaking] = useState<{ text: string; noteId: string | null } | null>(null);
  const [body, setBody] = useState(note?.body ?? "");
  const [visibility, setVisibility] = useState<NoteVisibility>(note?.visibility ?? "private");
  const [status, setStatus] = useState<Status>("saved");
  const [message, setMessage] = useState<string | null>(null);
  const noteId = useRef(note?.id ?? null);
  const latest = useRef({ body, visibility });
  const saving = useRef<Promise<void> | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const dirty = useRef(false);

  const flush = useCallback(async () => {
    window.clearTimeout(timer.current);
    // One save at a time, in order: a later one waits for the first note id.
    while (saving.current) await saving.current;
    if (!dirty.current) return;
    // Nothing typed yet and no note: nothing to write.
    if (!noteId.current && !latest.current.body.trim()) {
      dirty.current = false;
      setStatus("saved");
      return;
    }
    dirty.current = false;
    const sent = latest.current;
    setStatus("saving");
    const run = (async () => {
      const r = await saveNote({ meetingId, noteId: noteId.current, body: sent.body, visibility: sent.visibility }).catch(() => ({
        ok: false as const,
        message: "Couldn't save your notes. Check your connection and try again.",
      }));
      if (r.ok) {
        noteId.current = r.id;
        setMessage(null);
        setStatus(dirty.current ? "unsaved" : "saved");
      } else {
        dirty.current = true;
        setMessage(r.message);
        setStatus("failed");
      }
    })();
    saving.current = run;
    await run;
    saving.current = null;
  }, [meetingId]);

  const change = (next: { body?: string; visibility?: NoteVisibility }, delay = SAVE_DELAY) => {
    if (next.body !== undefined) setBody(next.body);
    if (next.visibility !== undefined) setVisibility(next.visibility);
    latest.current = { ...latest.current, ...next };
    dirty.current = true;
    setStatus("unsaved");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void flush(), delay);
  };

  // Unsaved notes: save on the way out, and ask the browser to hold the page while they do.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty.current || saving.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      if (dirty.current) void flush();
    };
  }, [flush]);

  const tooLong = body.length > MAX_NOTE;
  return (
    <section aria-labelledby="my-notes" className="mt-8">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="my-notes" className="min-w-0 flex-1 text-sm font-semibold text-ink">
          My notes
        </h2>
        <SaveState status={status} onRetry={() => void flush()} />
        <Segmented<NoteVisibility>
          size="sm"
          aria-label="Who can read these notes"
          value={visibility}
          onValueChange={(v) => change({ visibility: v }, 0)}
          options={[
            { value: "private", label: NOTE_VISIBILITY.private.label },
            { value: "matter", label: NOTE_VISIBILITY.matter.label },
          ]}
        />
      </div>
      <p className="mt-1 text-xs text-muted">{NOTE_VISIBILITY[visibility].hint}</p>
      <textarea
        aria-labelledby="my-notes"
        aria-describedby={message || tooLong ? "notes-error" : undefined}
        className="mt-3 min-h-[320px] w-full resize-y rounded-lg border border-line bg-card px-4 py-3 text-[15px] leading-7 text-ink placeholder:text-muted focus-visible:border-cta focus-visible:outline-none"
        placeholder="Write notes as the meeting goes…"
        value={body}
        onChange={(e) => change({ body: e.target.value })}
        onSelect={(e) => {
          const t = e.currentTarget;
          setSelected(t.value.slice(t.selectionStart, t.selectionEnd).trim());
        }}
        onBlur={() => void flush()}
      />
      {members.length ? (
        <div className="mt-2 flex items-center justify-end gap-3">
          <p className="text-xs text-muted">{selected ? null : "Select words in your notes to make them a task."}</p>
          <Button
            size="sm"
            variant="secondary"
            disabled={!selected}
            onClick={async () => {
              // The note is saved first, so the task can link back to it.
              await flush();
              setMaking({ text: selected, noteId: noteId.current });
            }}
          >
            Make a task
          </Button>
        </div>
      ) : null}
      {making ? (
        <MakeTask
          meetingId={meetingId}
          noteId={making.noteId}
          text={making.text}
          members={members}
          viewerId={viewerId}
          timeZone={timeZone}
          onClose={() => setMaking(null)}
          onMade={(message) => onTaskMade?.(message)}
        />
      ) : null}
      {message || tooLong ? (
        <p id="notes-error" role="alert" className="mt-1 text-xs text-danger">
          {tooLong ? "These notes are too long to save. Move some into a document." : message}
        </p>
      ) : null}
    </section>
  );
}

function SaveState({ status, onRetry }: { status: Status; onRetry: () => void }) {
  if (status === "failed") {
    return (
      <Button size="sm" variant="ghost" onClick={onRetry}>
        Retry saving
      </Button>
    );
  }
  const text = status === "saving" ? "Saving…" : status === "unsaved" ? "Editing" : "Saved";
  return (
    <span role="status" className="text-xs text-muted">
      {text}
    </span>
  );
}
