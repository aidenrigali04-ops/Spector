"use client";

import { calendarDate, exactTime, zonedTime } from "@spector/core";
import { refusedAi, type RecapDraft } from "@spector/core/meetings";
import { Check, Share2, Sparkles } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { sendHeldRecap, shareMeeting, unshareMeeting } from "@/app/(paper)/(app)/meetings/actions";
import { useAsking } from "@/components/ai/asking";
import { PortalAudience } from "@/components/portal/portal-audience";
import { useShell } from "@/components/shell/shell-context";
import { Button, Callout, Checkbox, Dialog, Field, Input, Textarea } from "@/components/ui";
import { useViewer } from "@/components/viewer";
import type { MeetingDetail } from "@/server/meetings/queries";
import type { MeetingRecap, MeetingSharing } from "@/server/meetings/share";

/*
 * Sharing a meeting with its client, from the meeting's panel (Meetings redesign R4). They see it in their portal under
 * a name written for them, with its time, who runs it and, when the person says so, how to join. A recap is written
 * here; the lines offered for it come from notes already shared with the matter, never from a private one.
 */

const RECAP_MAX = 5000;
/** The most lines of the notes offered for a recap: past that, the notes themselves are the place to copy from. */
const LINES_MAX = 60;

/** The shared notes' lines, once each, in the order they were written. */
export function recapLines(m: Pick<MeetingDetail, "notes">): string[] {
  const lines = m.notes.filter((n) => n.visibility === "matter").flatMap((n) => n.body.split("\n"));
  return [...new Set(lines.map((l) => l.trim()).filter(Boolean))].slice(0, LINES_MAX);
}

/** Where a recap stands with the client. */
function standing(r: MeetingRecap, timeZone: string): string {
  const at = exactTime(new Date(r.at), timeZone);
  switch (r.status) {
    case "draft":
      return "A draft, not sent";
    case "held":
      return "Waiting for an attorney to read it";
    case "sent":
      return `Sent ${at}. Not read yet`;
    case "delivered":
      return `Reached them ${at}`;
    case "failed":
      return "Didn't reach them";
  }
}

/** "at Jan 5, 2027, 10:00 AM", or "on Jan 6, 2027" for one that's all day. */
const whenItIs = (at: { startsAt: string; days?: { from: string } }, timeZone: string) =>
  at.days ? `on ${calendarDate(new Date(zonedTime(at.days.from, "12:00", timeZone)), timeZone)}` : `at ${exactTime(new Date(at.startsAt), timeZone)}`;

/** When the client is told it is, when that isn't what the meeting says; null when there's nothing to tell apart. */
function whenTheySee(m: MeetingDetail, when: MeetingSharing["when"]): string | null {
  if (!when) return "Its time changed on Calendar, so they don't see it now. Open the meeting from its new time there, and share that one.";
  if (when.state === "canceled" && m.state !== "canceled") return "It was deleted from Calendar, so they see it as canceled.";
  if (Date.parse(when.startsAt) !== Date.parse(m.startsAt)) return `It moved on Calendar: they see it ${whenItIs(when, m.timeZone)}.`;
  return null;
}

/** What isn't sent yet for one client and matter. The attempt names it, so it can't go twice when a reply is lost. */
interface Draft {
  recap: string;
  attempt: string;
  /** An attorney reads it before it goes. */
  hold: boolean;
  /** What Spector said of the draft it wrote, while that's what is there or it was changed from it. */
  drafted?: { unsure: string[]; leftOut: string[]; dropped: number; more: boolean; cut: boolean };
}
const LOST = "Couldn't reach Spector. Check your connection and try again.";

export function ShareWithClient({
  meeting: m,
  sharing,
  drafts: canDraft,
  settle,
  now,
  actionClass,
  subClass,
}: {
  meeting: MeetingDetail;
  sharing: MeetingSharing;
  /** Spector can write a first draft of the recap. */
  drafts: boolean;
  /** Saves the notes on the page, and says whether they're all saved. */
  settle: () => Promise<boolean>;
  now: string;
  /** The panel's look for something to do, and for the line under it. */
  actionClass: string;
  subClass: string;
}) {
  const router = useRouter();
  const { notify } = useShell();
  const { role } = useViewer();
  /** The client and matter it was opened for: refiled meanwhile, it's still theirs that's on screen. */
  const [to, setTo] = useState<{ client: { id: string; name: string }; matterId: string | null } | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [sending, start] = useTransition();
  /** Kept while the dialog is closed, so a recap half written isn't lost to a stray Escape; each for whom it was written. */
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const { share, recaps, when } = sharing;
  const client = m.client;
  if (!client) {
    return (
      <button type="button" className={actionClass} disabled>
        <Share2 aria-hidden className="mt-0.5 size-4 shrink-0 text-muted" />
        <span className="text-[13px] font-medium text-muted">
          Share with the client
          <span className={subClass}>File the meeting first: it&rsquo;s shared with the client it&rsquo;s filed with.</span>
        </span>
      </button>
    );
  }
  const reviews = role === "owner" || role === "admin" || role === "attorney";
  const told = recaps.some((r) => ["sent", "delivered"].includes(r.status));

  /** The notes save as they're typed, and the page doesn't read them back: their lines are read as this opens. */
  const write = () => {
    const key = keyOf(client.id, m.matter?.id ?? null);
    setDrafts((d) => (d[key] ? d : { ...d, [key]: { recap: "", attempt: crypto.randomUUID(), hold: false } }));
    setTo({ client, matterId: m.matter?.id ?? null });
    router.refresh();
  };
  const close = () => setTo(null);
  const key = to && keyOf(to.client.id, to.matterId);
  const seen = whenTheySee(m, when);

  const run = (act: () => Promise<{ ok: true } | { ok: false; message: string }>, done: string, after?: () => void) =>
    start(async () => {
      const r = await act().catch(() => ({ ok: false as const, message: LOST }));
      notify(r.ok ? done : r.message);
      if (r.ok) after?.();
    });

  return (
    <>
      {share ? (
        <section aria-label="In the client portal" className="mb-1 rounded-lg border border-line bg-paper px-3 py-2.5 text-[13px] leading-[18px]">
          <div className="flex items-start gap-1.5 font-medium text-ink">
            <Check aria-hidden className="mt-0.5 size-3.5 shrink-0 text-ok" />
            <span className="min-w-0 break-words">In {client.name}&rsquo;s portal</span>
            <button type="button" className="ml-auto shrink-0 text-xs leading-[18px] font-normal text-cta-ink hover:underline" onClick={write}>
              Change<span className="sr-only"> what the client sees</span>
            </button>
          </div>
          <p className="mt-0.5 break-words text-muted">
            As &ldquo;{share.title}&rdquo;, shared by {share.by}
          </p>
          {seen ? <p className="mt-1.5 break-words text-ink-2">{seen}</p> : null}
          {recaps.length ? (
            <ul className="mt-2 flex flex-col gap-2 border-t border-line pt-2">
              {recaps.map((r) => (
                <li key={r.id}>
                  <details open={r.status === "held" && reviews}>
                    <summary className="cursor-pointer rounded-sm text-ink focus-visible:outline-2 focus-visible:outline-cta">
                      Recap <span className="text-muted">· {standing(r, m.timeZone)}</span>
                    </summary>
                    <p className="scroll-quiet mt-1.5 max-h-48 overflow-y-auto break-words whitespace-pre-line text-ink-2" tabIndex={0}>
                      {r.body}
                    </p>
                    <p className="mt-1 text-xs text-muted">By {r.by}</p>
                  </details>
                  {r.status === "held" && reviews ? (
                    <Button size="sm" variant="primary" className="mt-2" disabled={sending} onClick={() => run(() => sendHeldRecap(r.id), "The recap is in their portal")}>
                      Approve and send
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : null}
          <div className="mt-2.5 flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={write}>
              {recaps.length ? "Write another recap" : "Write a recap"}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setLeaving(true)}>
              Take it out
            </Button>
          </div>
        </section>
      ) : (
        <button type="button" className={actionClass} onClick={write}>
          <Share2 aria-hidden className="mt-0.5 size-4 shrink-0 text-ink-2" />
          <span className="min-w-0 text-[13px] font-medium break-words">
            Share with {client.name}
            <span className={subClass}>They see it in their portal. You pick what goes in.</span>
          </span>
        </button>
      )}

      <Dialog
        open={to !== null}
        onOpenChange={(o) => (o ? null : close())}
        width={560}
        title={share ? `What ${to?.client.name ?? client.name} sees` : `Share with ${to?.client.name ?? client.name}`}
        description="It shows in their client portal under this name, with its time and who runs it. Your title, notes and tasks stay with the firm."
      >
        {to && key && drafts[key] ? (
          <ShareForm
            meeting={m}
            to={to}
            moved={to.client.id !== client.id || to.matterId !== (m.matter?.id ?? null)}
            sharing={sharing}
            now={now}
            draft={drafts[key]}
            canDraft={canDraft && !refusedAi(m.participants).length}
            settle={settle}
            onDraft={(change) => setDrafts((d) => ({ ...d, [key]: { ...d[key]!, ...change } }))}
            onCancel={close}
            onDone={(said) => {
              setDrafts((d) => Object.fromEntries(Object.entries(d).filter(([k]) => k !== key)));
              close();
              notify(said);
            }}
          />
        ) : null}
      </Dialog>

      <Dialog
        open={leaving}
        onOpenChange={setLeaving}
        title="Take it out of their portal?"
        description={`${client.name} won't see this meeting there any more.${told ? " What you've sent them about it stays with their updates." : ""}`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setLeaving(false)}>
              Keep it
            </Button>
            <Button variant="primary" disabled={sending} onClick={() => run(() => unshareMeeting(m.id), "Taken out of their portal", () => setLeaving(false))}>
              Take it out
            </Button>
          </>
        }
      />
    </>
  );
}

const keyOf = (clientId: string, matterId: string | null) => `${clientId}/${matterId ?? ""}`;
const PLACE = { link: "Show the video link, so they can join from there", location: "Show where it is", both: "Show the video link and where it is" };

function ShareForm({
  meeting: m,
  to,
  moved,
  sharing: { share, place, recaps, when },
  now,
  draft: { recap, attempt, hold, drafted },
  canDraft,
  settle,
  onDraft,
  onCancel,
  onDone,
}: {
  meeting: MeetingDetail;
  /** Whom it's for. */
  to: { client: { id: string; name: string }; matterId: string | null };
  /** It's filed with someone else now. */
  moved: boolean;
  sharing: MeetingSharing;
  now: string;
  draft: Draft;
  canDraft: boolean;
  settle: () => Promise<boolean>;
  onDraft: (change: Partial<Draft>) => void;
  onCancel: () => void;
  onDone: (said: string) => void;
}) {
  // Null until it's changed here: a colleague may change either meanwhile. The firm's own title may say more than the
  // client should read, so the name doesn't start from it.
  const [named, setTitle] = useState<string | null>(null);
  const [placed, setWithPlace] = useState<boolean | null>(null);
  const title = named ?? share?.title ?? `Meeting with ${m.organizer.name}`;
  const withPlace = placed ?? share?.withPlace ?? true;
  const [error, setError] = useState<{ message: string; field?: "title" | "recap" } | null>(null);
  const [pending, start] = useTransition();
  const box = useRef<HTMLTextAreaElement>(null);
  /** On its way: a second Enter before the button says so would send it twice. */
  const going = useRef(false);
  const linesId = useId();
  const at = when ?? m;
  const toCome = at.state === "scheduled" && Date.parse(at.startsAt) > Date.parse(now);
  const written = recap.split("\n").map((l) => l.trim());
  const lines = recapLines(m).filter((l) => !written.includes(l));
  const some = recap.trim() !== "";

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (going.current) return;
        going.current = true;
        start(async () => {
          const r = await shareMeeting(m.id, {
            // The first time, all of it; after that, what was changed here.
            title: share ? named : title,
            withPlace: share ? placed : withPlace,
            recap,
            hold: some && hold,
            clientId: to.client.id,
            matterId: to.matterId,
            attempt,
          }).catch(() => ({ ok: false as const, message: LOST, field: undefined }));
          going.current = false;
          if (!r.ok) return setError(r);
          onDone(some && hold ? "The recap is waiting for an attorney" : share && !some ? "Saved" : "It's in their portal");
        });
      }}
    >
      <Field label="What they'll see it called" hint={`Here it's “${m.title}”.`} error={error?.field === "title" ? error.message : undefined}>
        {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} value={title} maxLength={200} required onChange={(e) => setTitle(e.currentTarget.value)} />}
      </Field>
      {place ? (
        <label className="flex items-center gap-2 text-sm text-ink">
          <Checkbox checked={withPlace} onCheckedChange={(on) => setWithPlace(on === true)} />
          {PLACE[place]}
        </label>
      ) : null}
      <Field label={toCome ? "Something to read before you meet" : recaps.length ? "Another recap" : "Recap"} optional error={error?.field === "recap" ? error.message : undefined}>
        {(ids) => (
          <Textarea
            ref={box}
            id={ids.id}
            aria-describedby={ids.describedBy}
            value={recap}
            maxLength={RECAP_MAX}
            rows={6}
            onChange={(e) => onDraft({ recap: e.currentTarget.value, ...(e.currentTarget.value.trim() ? {} : { drafted: undefined }) })}
          />
        )}
      </Field>
      {canDraft && !toCome && !moved ? <DraftWithSpector meetingId={m.id} empty={!some} drafted={drafted} settle={settle} onDraft={onDraft} onDone={() => box.current?.focus()} /> : null}
      {lines.length ? (
        <div role="group" aria-labelledby={linesId} className="-mt-1">
          <p id={linesId} className="text-xs text-muted">
            Lines from the shared notes, to add to it
          </p>
          <ul className="scroll-quiet mt-1.5 max-h-40 overflow-y-auto rounded-md border border-line">
            {lines.map((l) => (
              <li key={l} className="flex items-start gap-2 border-b border-line px-2.5 py-1.5 text-[13px] leading-[18px] text-ink-2 last:border-b-0">
                <span className="min-w-0 flex-1 break-words">{l}</span>
                <button
                  type="button"
                  aria-label={`Add “${l}”`}
                  className="shrink-0 rounded-sm text-xs leading-[18px] text-cta-ink hover:underline focus-visible:outline-2 focus-visible:outline-cta"
                  onClick={() => {
                    onDraft({ recap: `${recap.trimEnd()}${some ? "\n" : ""}${l}`.slice(0, RECAP_MAX) });
                    // Its button leaves the list, so the keyboard goes where the words went.
                    box.current?.focus();
                  }}
                >
                  Add
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {some ? (
        <label className="flex items-start gap-2 text-sm text-ink">
          <Checkbox className="mt-0.5" checked={hold} onCheckedChange={(on) => onDraft({ hold: on === true })} />
          <span>
            Have an attorney read it first
            <span className="mt-0.5 block text-xs text-muted">Settlement offers, advice and strategy go to an attorney before the client.</span>
          </span>
        </label>
      ) : null}
      <div className="flex flex-col gap-1 text-xs text-muted">
        <p>{whenTheySee(m, when) ?? `They see it ${whenItIs(at, m.timeZone)}.${m.event ? " If it moves on Calendar, they see its new time." : ""}`}</p>
        <p role="status">
          <PortalAudience clientId={to.client.id} matterId={to.matterId} />
        </p>
      </div>
      {moved ? <Callout tone="warn">{`This meeting isn't filed with ${to.client.name} the same way any more, so it can't be shared from here. Close this, and check who would see it. What you wrote stays with ${to.client.name}.`}</Callout> : null}
      {error && !error.field ? <Callout tone="danger">{error.message}</Callout> : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" loading={pending} disabled={moved || !when}>
          {!share ? "Share" : some ? (hold ? "Hold for review" : "Send") : "Save"}
        </Button>
      </div>
    </form>
  );
}

/** As many of the draft's paragraphs as a recap holds. */
function fitted(text: string): { recap: string; cut: boolean } {
  const kept: string[] = [];
  for (const p of text.split("\n\n")) {
    if ([...kept, p].join("\n\n").length > RECAP_MAX) return { recap: kept.join("\n\n") || text.slice(0, RECAP_MAX), cut: true };
    kept.push(p);
  }
  return { recap: text, cut: false };
}

const NO_DRAFT: Record<Exclude<RecapDraft["status"], "drafted">, string> = {
  nothing: "Spector found nothing in the shared notes for the client.",
  unbacked: "Spector wrote something, but couldn't point to where it comes from in the notes, so it isn't shown. Try again.",
  empty: "Nothing is written in the shared notes yet.",
  too_long: "The shared notes are too long to read at once.",
  refused: "Spector couldn't write one from these notes.",
};

/**
 * A first draft of the recap, from the notes shared with the matter (AI from the typed notes). It fills the box for the
 * person to change, with an attorney's reading asked for, and says what to check and what it kept out. It never writes
 * over words that are there.
 */
function DraftWithSpector({
  meetingId,
  empty,
  drafted,
  settle,
  onDraft,
  onDone,
}: {
  meetingId: string;
  empty: boolean;
  drafted: Draft["drafted"];
  settle: () => Promise<boolean>;
  onDraft: (change: Partial<Draft>) => void;
  onDone: () => void;
}) {
  const viewer = useViewer();
  const { asked, now, send, dismiss } = useAsking<object, { draft: RecapDraft }>(`${viewer.id}:meeting:${meetingId}:recap`, (body) => (body.status ? { draft: body as unknown as RecapDraft } : null));
  /** Why a draft wasn't written, or wasn't put in the box. */
  const [not, setNot] = useState<"unsaved" | "written" | null>(null);
  const boxIsEmpty = useRef(empty);
  useEffect(() => {
    boxIsEmpty.current = empty;
  }, [empty]);
  // The dialog closed on it: a draft that came later would have nobody looking at it, and the box may be another's.
  const leave = useRef(dismiss);
  const gone = useRef(false);
  useEffect(() => {
    const drop = leave.current;
    gone.current = false;
    return () => {
      gone.current = true;
      drop();
    };
  }, []);
  const reply = asked?.reply;
  const write = async () => {
    setNot(null);
    const kept = await settle();
    if (gone.current) return;
    if (!kept) return setNot("unsaved");
    await send({}, `/api/meetings/${meetingId}/recap`, {});
    if (gone.current) return;
    const came = now()?.reply;
    if (came?.status !== "read" || came.draft.status !== "drafted") return;
    if (!boxIsEmpty.current) return setNot("written");
    const { recap, cut } = fitted(came.draft.text);
    onDraft({ recap, hold: true, drafted: { unsure: came.draft.unsure, leftOut: came.draft.leftOut, dropped: came.draft.dropped, more: came.draft.full ?? false, cut } });
    onDone();
  };
  const said =
    not === "unsaved"
      ? "Your latest notes aren't saved yet, so Spector can't read them. Save them first."
      : not === "written"
        ? "You wrote something first, so the draft wasn't put in. Empty the box to draft again."
        : reply?.status === "failed"
          ? reply.message
          : reply?.status === "read" && reply.draft.status !== "drafted"
            ? NO_DRAFT[reply.draft.status]
            : null;
  const leftOut = drafted?.leftOut ?? (reply?.status === "read" && reply.draft.status === "nothing" ? reply.draft.leftOut : []);
  return (
    <div className="-mt-2 flex flex-col gap-1.5 text-xs text-muted">
      {empty ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" variant="secondary" loading={reply?.status === "asking"} onClick={() => void write()}>
            <Sparkles aria-hidden className="size-3.5" />
            Draft with Spector
          </Button>
          {reply?.status === "asking" ? (
            <Button type="button" size="sm" variant="ghost" onClick={dismiss}>
              Stop
            </Button>
          ) : (
            <span>From the shared notes. You change it before it goes.</span>
          )}
        </div>
      ) : null}
      <div role="status" className="flex flex-col gap-1">
        {said ? <p className="text-ink-2">{said}</p> : null}
        {drafted ? <p>Spector drafted this from the shared notes. Read it against them before it goes.</p> : null}
        {drafted?.unsure.length ? <p className="text-chip-warn-ink">Check against the notes: {drafted.unsure.join(", ")}</p> : null}
        {drafted?.dropped ? (
          <p className="text-chip-warn-ink">
            {drafted.dropped === 1 ? "One paragraph was" : `${drafted.dropped} paragraphs were`} left out: Spector couldn&apos;t rest {drafted.dropped === 1 ? "it" : "them"} on a line for the client. Check the notes for what&apos;s missing.
          </p>
        ) : null}
        {drafted?.cut ? <p>The draft was longer than a recap can be, so its last part was left off.</p> : null}
        {drafted?.more ? <p>That&apos;s as much as Spector writes at once, so the notes may have more for the client.</p> : null}
      </div>
      {leftOut.length ? (
        <details>
          <summary className="cursor-pointer rounded-sm text-ink-2 focus-visible:outline-2 focus-visible:outline-cta">
            {leftOut.length === 1 ? "One line was" : `${leftOut.length} lines were`} kept out as the firm&apos;s own
          </summary>
          <ul className="mt-1 list-disc pl-5">
            {leftOut.map((l, i) => (
              <li key={i} className="break-words">
                {l}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
