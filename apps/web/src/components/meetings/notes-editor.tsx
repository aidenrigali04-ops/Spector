"use client";

import { MAX_NOTE, textBlocks, type NoteVisibility } from "@spector/core/meetings";
import type { Editor, JSONContent } from "@tiptap/react";
import { Lock } from "lucide-react";
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { saveNote } from "@/app/(paper)/(app)/meetings/actions";
import { NotesBody } from "@/components/docs/notes-body";
import { Button } from "@/components/ui";
import { MakeTask } from "./make-task";

/** How long typing rests before the notes save. */
const SAVE_DELAY = 800;

type Status = "saved" | "unsaved" | "saving" | "failed";

/** A note as the notepad opens it. */
export interface OpenNote {
  id: string;
  body: string;
  doc: object | null;
  visibility: NoteVisibility;
}

/** What a note opens with: its document, else its text as paragraphs. */
export function noteContent(note: Pick<OpenNote, "body" | "doc"> | null): JSONContent | null {
  if (!note) return null;
  if (note.doc) return note.doc as JSONContent;
  return note.body ? { type: "doc", content: textBlocks(note.body) as JSONContent[] } : null;
}

/**
 * The person's notes on a meeting (redesign R2), as Granola's notepad, in the Docs editor: the notepad, shared with
 * everyone who can open the meeting and marked privileged, and a private block that's the author's alone. Each
 * saves itself, and the first save writes the note that every later one changes, so reopening shows one record of
 * each. Words selected in either become a task (slice 4).
 */
export function NotesEditor({
  meetingId,
  shared,
  personal,
  members = [],
  viewerId = "",
  timeZone = "UTC",
  onTaskMade,
  onEditor,
  onShared,
  saves,
  readOnly = false,
}: {
  meetingId: string;
  /** The person's shared note, if they've written one. */
  shared: OpenNote | null;
  /** Their private note, if they've written one. */
  personal: OpenNote | null;
  /** Who a task made from the notes can be for (slice 4); none, and the notes offer no task. */
  members?: { id: string; name: string }[];
  viewerId?: string;
  timeZone?: string;
  onTaskMade?: (message: string) => void;
  /** Each editor, once it's made: for a template's headings, and what Spector adds or points to. */
  onEditor?: (note: NoteVisibility, editor: Editor) => void;
  /** Which note the shared one is, once it's first saved. */
  onShared?: (id: string) => void;
  /** Saves both notes now, and says whether the shared one is all saved: it's the only one Spector reads. */
  saves?: Ref<() => Promise<boolean>>;
  /** They can only look at the matter (Firm setup, Slice 4b): the notepad is the team's, and private notes stay theirs. */
  readOnly?: boolean;
}) {
  const [selected, setSelected] = useState<{ text: string; block: NoteVisibility } | null>(null);
  const [making, setMaking] = useState<{ text: string; noteId: string | null } | null>(null);
  const notepad = useNoteSaver(meetingId, shared, "matter", onShared);
  const mine = useNoteSaver(meetingId, personal, "private");
  const blocks = { matter: notepad, private: mine };
  const { flush: saveShared } = notepad;
  const { flush: savePrivate } = mine;
  useImperativeHandle(
    saves,
    () => () => {
      void savePrivate();
      return saveShared();
    },
    [saveShared, savePrivate],
  );

  return (
    <section aria-label="Notes" className="mt-6">
      {readOnly ? (
        // What they wrote while they worked on it is still there to read.
        shared ? <NotesBody label="Notes" content={noteContent(shared)} editable={false} onReady={(e) => onEditor?.("matter", e)} /> : null
      ) : (
        <>
          <div className="flex items-center justify-end gap-3">
            <SaveState saver={notepad} />
          </div>
          <NotesBody
            label="Notes"
            placeholder="Write notes as the meeting goes…"
            content={noteContent(shared)}
            onChange={(doc, text) => notepad.change(doc, text)}
            onSelect={(text) => setSelected(text ? { text, block: "matter" } : null)}
            onBlur={() => void notepad.flush()}
            onReady={(e) => onEditor?.("matter", e)}
            describedBy="notepad-hint"
            className="min-h-[220px]"
          />
          <p id="notepad-hint" className="mt-2 text-xs text-muted">
            Everyone who can open this meeting reads these notes. They&apos;re marked privileged and confidential.
          </p>
          <NoteError saver={notepad} id="notepad-error" />
        </>
      )}

      <section aria-labelledby="private-notes" className="mt-6 rounded-lg border border-line bg-surface/50 px-4 py-3">
        <div className="mb-1 flex items-center gap-2">
          <Lock aria-hidden className="size-3.5 text-muted" />
          <h2 id="private-notes" className="min-w-0 flex-1 text-xs font-medium text-ink-2">
            Private notes · only you
          </h2>
          <SaveState saver={mine} />
        </div>
        <NotesBody
          label="Private notes"
          placeholder="Notes only you will see"
          content={noteContent(personal)}
          onChange={(doc, text) => mine.change(doc, text)}
          onSelect={(text) => setSelected(text ? { text, block: "private" } : null)}
          onBlur={() => void mine.flush()}
          onReady={(e) => onEditor?.("private", e)}
          className="min-h-[56px]"
        />
        <NoteError saver={mine} id="private-error" />
      </section>

      {members.length && !readOnly ? (
        <div className="mt-2 flex items-center justify-end gap-3">
          <p className="text-xs text-muted">{selected ? null : "Select words in your notes to make them a task."}</p>
          <Button
            size="sm"
            variant="secondary"
            disabled={!selected}
            onMouseDown={(e) => e.preventDefault()}
            onClick={async () => {
              if (!selected) return;
              // The note is saved first, so the task can link back to it.
              const saver = blocks[selected.block];
              await saver.flush();
              setMaking({ text: selected.text, noteId: saver.noteId() });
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
    </section>
  );
}

interface Saver {
  status: Status;
  message: string | null;
  tooLong: boolean;
  change: (doc: JSONContent, text: string) => void;
  /** Whether all that's typed is saved. */
  flush: () => Promise<boolean>;
  noteId: () => string | null;
}

/**
 * Keeps one note saved: a rest in typing saves it, leaving the page saves it, and one save runs at a time, in order,
 * so a later one waits for the first's note id. Its visibility is fixed: the notepad is shared, the block private.
 */
function useNoteSaver(meetingId: string, note: OpenNote | null, visibility: NoteVisibility, onMade?: (id: string) => void): Saver {
  const [status, setStatus] = useState<Status>("saved");
  const [message, setMessage] = useState<string | null>(null);
  const [tooLong, setTooLong] = useState(false);
  const id = useRef(note?.id ?? null);
  const latest = useRef<{ doc: JSONContent | null; text: string }>({ doc: null, text: note?.body ?? "" });
  const saving = useRef<Promise<void> | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const dirty = useRef(false);
  const made = useRef(onMade);
  useEffect(() => {
    made.current = onMade;
  }, [onMade]);

  const flush = useCallback(async () => {
    window.clearTimeout(timer.current);
    while (saving.current) await saving.current;
    if (!dirty.current) return true;
    // Nothing written yet and no note: nothing to save.
    if (!id.current && !latest.current.text.trim()) {
      dirty.current = false;
      setStatus("saved");
      return true;
    }
    if (latest.current.text.length > MAX_NOTE) {
      setStatus("failed");
      return false;
    }
    dirty.current = false;
    const sent = latest.current;
    setStatus("saving");
    const run = (async () => {
      const r = await saveNote({ meetingId, noteId: id.current, body: sent.text, visibility, doc: sent.doc }).catch(() => ({
        ok: false as const,
        message: "Couldn't save your notes. Check your connection and try again.",
      }));
      if (r.ok) {
        if (id.current !== r.id) made.current?.(r.id);
        id.current = r.id;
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
    return !dirty.current;
  }, [meetingId, visibility]);

  const change = useCallback(
    (doc: JSONContent, text: string) => {
      latest.current = { doc, text };
      setTooLong(text.length > MAX_NOTE);
      dirty.current = true;
      setStatus("unsaved");
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void flush(), SAVE_DELAY);
    },
    [flush],
  );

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

  return { status, message, tooLong, change, flush, noteId: () => id.current };
}

function NoteError({ saver, id }: { saver: Saver; id: string }) {
  if (!saver.message && !saver.tooLong) return null;
  return (
    <p id={id} role="alert" className="mt-1 text-xs text-danger">
      {saver.tooLong ? "These notes are too long to save. Move some into a document." : saver.message}
    </p>
  );
}

function SaveState({ saver }: { saver: Saver }) {
  if (saver.status === "failed" && !saver.tooLong) {
    return (
      <Button size="sm" variant="ghost" onClick={() => void saver.flush()}>
        Retry saving
      </Button>
    );
  }
  const text = saver.status === "saving" ? "Saving…" : saver.status === "unsaved" ? "Editing" : "Saved";
  return (
    <span role="status" className="text-xs text-muted">
      {text}
    </span>
  );
}
