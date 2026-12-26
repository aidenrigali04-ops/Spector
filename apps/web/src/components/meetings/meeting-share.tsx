"use client";

import { exactTime } from "@spector/core";
import { Check, Share2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useRef, useState, useTransition } from "react";
import { sendHeldRecap, shareMeeting, unshareMeeting } from "@/app/(paper)/(app)/meetings/actions";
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

export function ShareWithClient({
  meeting: m,
  sharing,
  now,
  actionClass,
  subClass,
}: {
  meeting: MeetingDetail;
  sharing: MeetingSharing;
  now: string;
  /** The panel's look for something to do, and for the line under it. */
  actionClass: string;
  subClass: string;
}) {
  const router = useRouter();
  const { notify } = useShell();
  const { role } = useViewer();
  const [open, setOpen] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [sending, start] = useTransition();
  /** Kept while the dialog is closed, so a recap half written isn't lost to a stray Escape. */
  const [recap, setRecap] = useState("");
  const { share, recaps } = sharing;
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
    setOpen(true);
    router.refresh();
  };

  const run = (act: () => Promise<{ ok: true } | { ok: false; message: string }>, done: string, after?: () => void) =>
    start(async () => {
      const r = await act();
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
        open={open}
        onOpenChange={setOpen}
        width={560}
        title={share ? `What ${client.name} sees` : `Share with ${client.name}`}
        description="It shows in their client portal under this name, with its time and who runs it. Your title, notes and tasks stay with the firm."
      >
        {open ? (
          <ShareForm
            meeting={m}
            client={client}
            sharing={sharing}
            now={now}
            recap={recap}
            onRecap={setRecap}
            onCancel={() => setOpen(false)}
            onDone={(said) => {
              setRecap("");
              setOpen(false);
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

const PLACE = { link: "Show the video link, so they can join from there", location: "Show where it is", both: "Show the video link and where it is" };

function ShareForm({
  meeting: m,
  client,
  sharing: { share, place, recaps },
  now,
  recap,
  onRecap,
  onCancel,
  onDone,
}: {
  meeting: MeetingDetail;
  client: { id: string; name: string };
  sharing: MeetingSharing;
  now: string;
  recap: string;
  onRecap: (text: string) => void;
  onCancel: () => void;
  onDone: (said: string) => void;
}) {
  // The firm's own title may say more than the client should read.
  const [title, setTitle] = useState(share?.title ?? `Meeting with ${m.organizer.name}`);
  const [withPlace, setWithPlace] = useState(share?.withPlace ?? true);
  const [hold, setHold] = useState(false);
  const [error, setError] = useState<{ message: string; field?: "title" | "recap" } | null>(null);
  const [pending, start] = useTransition();
  const box = useRef<HTMLTextAreaElement>(null);
  const linesId = useId();
  const toCome = m.state === "scheduled" && Date.parse(m.startsAt) > Date.parse(now);
  const written = recap.split("\n").map((l) => l.trim());
  const lines = recapLines(m).filter((l) => !written.includes(l));
  const some = recap.trim() !== "";

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const r = await shareMeeting(m.id, { title, withPlace, recap, hold: some && hold, clientId: client.id, matterId: m.matter?.id ?? null });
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
            onChange={(e) => onRecap(e.currentTarget.value)}
          />
        )}
      </Field>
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
                    onRecap(`${recap.trimEnd()}${some ? "\n" : ""}${l}`.slice(0, RECAP_MAX));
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
          <Checkbox className="mt-0.5" checked={hold} onCheckedChange={(on) => setHold(on === true)} />
          <span>
            Have an attorney read it first
            <span className="mt-0.5 block text-xs text-muted">Settlement offers, advice and strategy go to an attorney before the client.</span>
          </span>
        </label>
      ) : null}
      <p role="status" className="text-xs text-muted">
        <PortalAudience clientId={client.id} matterId={m.matter?.id ?? null} />
      </p>
      {error && !error.field ? <Callout tone="danger">{error.message}</Callout> : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" loading={pending}>
          {!share ? "Share" : some ? (hold ? "Hold for review" : "Send") : "Save"}
        </Button>
      </div>
    </form>
  );
}
