"use client";

import { fold, shortDay } from "@spector/core";
import {
  answerBlocks,
  inMeetingParts,
  MEETING_ASK_MAX,
  MEETING_EARLIER,
  MEETING_EARLIER_ANSWER_MAX,
  MEETING_PART_TITLES,
  refusedAi,
  refusedCopy,
  taskMadeOf,
  type MeetingAnswer,
  type MeetingAsked,
  type MeetingPoint,
  type MeetingReading,
  type MeetingTasks,
  type NoteLink,
  type ProposedTask,
} from "@spector/core/meetings";
import { ListChecks, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { useAsking, type Reply } from "@/components/ai/asking";
import { NotRead, RecordLinks } from "@/components/ai/record-links";
import { Dropped, SpectorFrame } from "@/components/ai/spector-frame";
import { useShell } from "@/components/shell/shell-context";
import { Badge, Button, FOCUS_RING, Textarea } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { MeetingDetail } from "@/server/meetings/queries";
import { MakeTask } from "./make-task";

/*
 * Spector on a meeting (AI from the typed notes): ask about it, sum its notes up, or find what they leave to be done, at
 * the top of its panel. Only the person who asked sees what comes back, and each point goes to the line it's from. It
 * writes nothing itself: they add an answer to their own notes, and save a task in the same dialog as one made by hand.
 */

/** What of it is switched on. */
export interface MeetingAi {
  read: boolean;
  tasks: boolean;
  recap: boolean;
}

/** The notes on the page, as the panel works with them. */
export interface NotesOnPage {
  /** Saves what's typed, and says whether it's all saved: Spector reads the notes as they're kept. */
  settle: () => Promise<boolean>;
  /** Shows a line. False when its words aren't in the note any more. */
  goTo: (line: NoteLink) => boolean;
  /** Puts blocks at the end of the person's shared or private note. */
  add: (note: MeetingAnswer["keep"], blocks: object[]) => "added" | "there" | "failed";
}

const UNSAVED = "Your latest notes aren't saved yet, so Spector can't read them. Save them, then ask again.";

const SAYS: Record<Exclude<MeetingReading["status"], "answered" | "not_noted">, string> = {
  unbacked: "Spector had an answer, but couldn't point to where it comes from, so it isn't shown. Try asking about a part of it.",
  empty: "Nothing is written in these notes yet.",
  nothing: "There's nothing in these notes to sum up yet.",
  too_long: "These notes are too long to read at once.",
  refused: "Spector couldn't answer that. Try asking it another way.",
};
const FOUND_NONE: Record<Exclude<MeetingTasks["status"], "found">, string> = {
  empty: "Nothing is written in the shared notes yet.",
  too_long: "These notes are too long to read at once.",
  refused: "Spector couldn't look for tasks in these notes.",
};

interface Question {
  /** Null for a summary. */
  question: string | null;
  earlier: MeetingAsked[];
}

/** Those before it, with this one when it was answered: for "and by when?" to follow. */
const andBefore = ({ question, reply, earlier }: Question & { reply: Reply<MeetingAnswer> }): MeetingAsked[] =>
  reply.status === "read" && reply.reading.status === "answered" && question !== null
    ? [...earlier, { question, answer: reply.reading.points.map((p) => p.text).join(" ").slice(0, MEETING_EARLIER_ANSWER_MAX) }].slice(-MEETING_EARLIER)
    : earlier;

export function MeetingSpector({
  meeting: m,
  ai,
  notes,
  viewerId,
  members,
  headingClass,
}: {
  meeting: MeetingDetail;
  ai: MeetingAi;
  notes: NotesOnPage;
  viewerId: string;
  members: { id: string; name: string }[];
  headingClass: string;
}) {
  const router = useRouter();
  const { notify } = useShell();
  const place = `${viewerId}:meeting:${m.id}`;
  const reading = useAsking<Question, MeetingAnswer>(`${place}:read`, (body) => (body.reading ? (body as unknown as MeetingAnswer) : null), place);
  const finding = useAsking<object, { found: MeetingTasks }>(`${place}:tasks`, (body) => (body.status ? { found: body as unknown as MeetingTasks } : null), place);
  const [typed, setTyped] = useState("");
  const [making, setMaking] = useState<ProposedTask | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  /** The last thing asked for: one before it that's still waiting on a save gives way. */
  const turn = useRef(0);
  const refused = refusedAi(m.participants).map((p) => p.name);
  // Somebody who can only look at the matter asks and reads; a task would be the matter's.
  const tasks = ai.tasks && !m.viewOnly;
  if (!ai.read && !tasks) return null;
  if (refused.length)
    return (
      <>
        <h2 className={headingClass}>Spector</h2>
        <p className="mb-3 px-2.5 text-[13px] leading-[18px] text-muted">{refusedCopy(refused)}</p>
      </>
    );

  const once = async (ask: () => Promise<void>) => {
    const mine = ++turn.current;
    const kept = await notes.settle();
    if (mine !== turn.current) return;
    if (!kept) return notify(UNSAVED);
    await ask();
    // A colleague may have typed since the page opened: what was read is what a link should find.
    router.refresh();
  };
  const send = (it: Question) =>
    reading.send(it, `/api/meetings/${m.id}/spector`, it.question === null ? { kind: "summary" } : { kind: "question", question: it.question, earlier: it.earlier });
  const read = (it: Question) => once(() => send(it));
  const askIt = () => {
    const question = typed.trim();
    if (!question) return box.current?.focus();
    void once(() => {
      const was = reading.now();
      // It stays in the box until it's asked: notes that can't be saved would lose it.
      setTyped((now) => (now.trim() === question ? "" : now));
      return send({ question, earlier: was ? andBefore(was) : [] });
    });
  };
  const find = () => void once(() => finding.send({}, `/api/meetings/${m.id}/tasks`, {}));
  const back = () => box.current?.focus();
  const go = (line: NoteLink) => {
    if (!notes.goTo(line)) notify("That line isn't in the notes any more.");
  };

  return (
    <section aria-label="Spector" className="mb-4 flex flex-col gap-2">
      <h2 className={cn(headingClass, "pb-0")}>Spector</h2>
      {ai.read ? (
        <form
          className="flex flex-col gap-2 px-0.5"
          onSubmit={(e) => {
            e.preventDefault();
            askIt();
          }}
        >
          <Textarea
            ref={box}
            aria-label="Ask about this meeting"
            placeholder={m.client ? "Ask about this meeting or its client" : "Ask about this meeting"}
            rows={2}
            value={typed}
            maxLength={MEETING_ASK_MAX}
            className="min-h-0 text-[13px]"
            onChange={(e) => setTyped(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
              e.preventDefault();
              askIt();
            }}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" size="sm" variant="primary" disabled={!typed.trim()}>
              Ask
            </Button>
            <Button size="sm" variant="secondary" onClick={() => void read({ question: null, earlier: [] })}>
              <Sparkles aria-hidden className="size-3.5" />
              Summarize
            </Button>
            {tasks ? <FindTasks onClick={find} /> : null}
          </div>
          <p className="px-2 text-xs text-muted">Reads the shared notes{m.client ? ", and for a question the firm's records too" : ""}. Private notes stay out.</p>
        </form>
      ) : (
        <div className="px-0.5">
          <FindTasks onClick={find} />
        </div>
      )}
      <Answer
        reading={reading}
        notes={notes}
        onlyViews={m.viewOnly !== null}
        onAgain={(it) => void read(it)}
        go={go}
        onDone={back}
      />
      <Tasks finding={finding} tasks={m.tasks} go={go} onAgain={find} onMake={setMaking} onDone={back} />
      {making ? (
        <MakeTask
          meetingId={m.id}
          noteId={making.from[0]!.note}
          text={making.words}
          proposed={{ title: making.text, ownerId: making.owner?.id ?? null, day: making.due?.day ?? null, commitment: making.whose }}
          members={members}
          viewerId={viewerId}
          timeZone={m.timeZone}
          onClose={() => setMaking(null)}
          onMade={notify}
        />
      ) : null}
    </section>
  );
}

const FindTasks = ({ onClick }: { onClick: () => void }) => (
  <Button size="sm" variant="secondary" onClick={onClick}>
    <ListChecks aria-hidden className="size-3.5" />
    Find tasks
  </Button>
);

const CARD = "max-h-[60vh]";

function Answer({
  reading: { asked, stop, dismiss },
  notes,
  onlyViews,
  onAgain,
  go,
  onDone,
}: {
  reading: ReturnType<typeof useAsking<Question, MeetingAnswer>>;
  notes: NotesOnPage;
  /** They can only look at the matter: what they keep is their own. */
  onlyViews: boolean;
  onAgain: (it: Question) => void;
  go: (line: NoteLink) => void;
  onDone: () => void;
}) {
  /** What came of adding or copying it. */
  const [note, setNote] = useState<{ about: object; text: string; added?: true } | null>(null);
  if (!asked) return null;
  const { reply, question } = asked;
  const said = note?.about === reply ? note : null;
  const answered = reply.status === "read" && reply.reading.status === "answered" ? { points: reply.reading.points, keep: onlyViews ? ("private" as const) : reply.keep } : null;
  const add = () => {
    if (!answered) return;
    const came = notes.add(answered.keep, answerBlocks(answered.points, question));
    const where = answered.keep === "matter" ? "your notes" : "your private notes";
    setNote({
      about: reply,
      text: came === "added" ? `Added to ${where}.` : came === "there" ? `It's already in ${where}.` : "It couldn't be added. Copy it instead.",
      ...(came === "failed" ? {} : { added: true as const }),
    });
  };
  const copy = async () => {
    if (!answered) return;
    const text = inMeetingParts(answered.points)
      .flatMap(({ part, points }) => [...(part ? [`${MEETING_PART_TITLES[part]}:`] : []), ...points.map((p) => `- ${p.text}`)])
      .join("\n");
    const done = await navigator.clipboard.writeText(text).then(
      () => true,
      () => false,
    );
    setNote((was) => ({ about: reply, text: done ? "Copied." : "The browser didn't allow copying.", ...(was?.about === reply && was.added ? { added: true as const } : {}) }));
  };
  return (
    <SpectorFrame
      status={reply.status}
      about={question ?? "Summary of the shared notes"}
      label={answered ? "Answer" : undefined}
      onStop={stop}
      onDismiss={dismiss}
      onDone={onDone}
      className={CARD}
      footer={
        reply.status === "asking" ? null : (
          <>
            {answered ? (
              <>
                {said?.added ? null : (
                  <Button size="sm" onClick={add}>
                    {answered.keep === "matter" ? "Add to my notes" : "Add to my private notes"}
                  </Button>
                )}
                <Button size="sm" variant="ghost" onClick={() => void copy()}>
                  Copy
                </Button>
              </>
            ) : (reply.status === "read" ? reply.reading.status === "unbacked" : !(reply.status === "failed" && reply.final)) ? (
              <Button size="sm" onClick={() => onAgain({ question, earlier: asked.earlier })}>
                Try again
              </Button>
            ) : null}
            <p role="status" className="min-w-0 flex-1 basis-full text-xs text-muted">
              {said?.text ?? (answered?.keep === "private" && !onlyViews ? "Not everyone who can open this meeting may open the firm's records it was given, so it's kept in your private notes." : null)}
            </p>
          </>
        )
      }
    >
      <Read reply={reply} go={go} />
    </SpectorFrame>
  );
}

function Read({ reply, go }: { reply: Reply<MeetingAnswer>; go: (line: NoteLink) => void }) {
  if (reply.status === "asking") return <p className="text-muted">Reading the notes…</p>;
  if (reply.status !== "read") return <p className="text-ink-2">{reply.status === "failed" ? reply.message : "Stopped."}</p>;
  const { reading, filed, notRead } = reply;
  if (reading.status !== "answered")
    return (
      <div className="flex flex-col gap-1.5">
        <p className="text-ink-2">{reading.status === "not_noted" ? `The notes ${filed ? "and records Spector read " : ""}don't say.` : SAYS[reading.status]}</p>
        <NotRead notRead={notRead} />
      </div>
    );
  return (
    <div className="flex flex-col gap-2.5">
      {inMeetingParts(reading.points).map(({ part, points }) => (
        <div key={part ?? "all"} className="flex flex-col gap-1.5">
          {part ? <h4 className="text-xs font-semibold text-ink-2">{MEETING_PART_TITLES[part]}</h4> : null}
          <ul className="flex flex-col gap-2">
            {points.map((point, i) => (
              <Point key={i} point={point} go={go} />
            ))}
          </ul>
        </div>
      ))}
      <Dropped count={reading.dropped} full={reading.full} />
      <NotRead notRead={notRead} />
    </div>
  );
}

const Point = ({ point, go }: { point: MeetingPoint; go: (line: NoteLink) => void }) => (
  <li className="flex flex-col gap-0.5">
    <p className="break-words">{point.text}</p>
    <Lines from={point.from} go={go} />
    {point.details ? <p className="text-xs text-muted">From the meeting&apos;s details</p> : null}
    {point.records?.length ? (
      <p className="flex flex-wrap gap-x-3 leading-6">
        <RecordLinks records={point.records} />
      </p>
    ) : null}
    <Unsure words={point.unsure} />
  </li>
);

const Unsure = ({ words }: { words: readonly string[] }) => (words.length ? <p className="text-xs text-chip-warn-ink">Check against where it comes from: {words.join(", ")}</p> : null);

const whose = (line: NoteLink) => (line.of === "mine" ? "Your notes" : `${line.by}'s notes`);

/** The lines something rests on, each going to its place in the notes. */
const Lines = ({ from, go }: { from: readonly NoteLink[]; go: (line: NoteLink) => void }) =>
  from.map((line, i) => (
    <button
      key={i}
      type="button"
      title={line.text}
      className={cn("max-w-full self-start truncate rounded-sm text-left text-xs leading-6 text-cta-ink underline-offset-2 hover:underline", FOCUS_RING)}
      onClick={() => go(line)}
    >
      <span className="sr-only">Go to the line in </span>
      {whose(line)}: “{line.text}”
    </button>
  ));

function Tasks({
  finding: { asked, stop, dismiss },
  tasks,
  go,
  onAgain,
  onMake,
  onDone,
}: {
  finding: ReturnType<typeof useAsking<object, { found: MeetingTasks }>>;
  /** Those already made from the notes. */
  tasks: MeetingDetail["tasks"];
  go: (line: NoteLink) => void;
  onAgain: () => void;
  onMake: (item: ProposedTask) => void;
  onDone: () => void;
}) {
  if (!asked) return null;
  const { reply } = asked;
  const found = reply.status === "read" ? reply.found : null;
  return (
    <SpectorFrame
      status={reply.status}
      about="Tasks in the shared notes"
      label={found?.status === "found" && found.items.length ? "Tasks found" : undefined}
      onStop={stop}
      onDismiss={dismiss}
      onDone={onDone}
      className={CARD}
      footer={
        reply.status === "stopped" || (reply.status === "failed" && !reply.final) ? (
          <Button size="sm" onClick={onAgain}>
            Try again
          </Button>
        ) : null
      }
    >
      {!found ? (
        <p className={reply.status === "asking" ? "text-muted" : "text-ink-2"}>{reply.status === "asking" ? "Looking for what's still to be done…" : reply.status === "failed" ? reply.message : "Stopped."}</p>
      ) : found.status !== "found" ? (
        <p className="text-ink-2">{FOUND_NONE[found.status]}</p>
      ) : (
        <div className="flex flex-col gap-2.5">
          {found.items.length ? (
            <ul className="flex flex-col gap-3">
              {found.items.map((item, i) => (
                <Found
                  key={i}
                  item={item}
                  already={taskMadeOf(
                    item,
                    tasks,
                    found.items.filter((x) => x.from[0]!.note === item.from[0]!.note && x.from[0]!.index === item.from[0]!.index).length === 1,
                  )}
                  go={go}
                  onMake={() => onMake(item)}
                />
              ))}
            </ul>
          ) : found.dropped ? null : (
            <p className="text-ink-2">The shared notes leave nothing to do.</p>
          )}
          <Dropped count={found.dropped} full={found.full} of="item" />
        </div>
      )}
    </SpectorFrame>
  );
}

type MadeTask = MeetingDetail["tasks"][number];
const itsOwner = (task: MadeTask) => `${task.owner}${task.done ? ", done" : ""}`;

function Found({ item, already: { made, near }, go, onMake }: { item: ProposedTask; already: { made: MadeTask | null; near: MadeTask | null }; go: (line: NoteLink) => void; onMake: () => void }) {
  const { text, from, unsure, who, owner, due, whose: its } = item;
  const when = due ? `“${due.words}”${due.day ? `, ${shortDay(due.day)}` : ""}` : "no date";
  return (
    <li className="flex flex-col gap-0.5">
      <p className="font-medium break-words">{text}</p>
      <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-ink-2">
        {owner?.name ?? who ?? "No owner"}, {when}
        {its === "client" ? <Badge tone="blue">Client&apos;s promise</Badge> : null}
      </p>
      <Lines from={from} go={go} />
      <Unsure words={unsure} />
      {near ? (
        <p className="mt-1 text-xs text-ink-2">
          This line has a task: {near.title}, {itsOwner(near)}
        </p>
      ) : null}
      {made ? (
        <p className="mt-1 text-xs text-ok">
          Already a task{fold(made.title) === fold(text) ? "" : `: ${made.title}`}, {itsOwner(made)}
        </p>
      ) : (
        <Button size="sm" className="mt-1 self-start" onClick={onMake}>
          Make task<span className="sr-only">: {text}</span>
        </Button>
      )}
    </li>
  );
}
