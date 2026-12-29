"use client";

import { followUpFields, followUpTitle } from "@spector/core/meetings";
import { CalendarPlus, Check, FileText } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  fileMeeting,
  openMemoInDocs,
  scheduleFollowUp,
} from "@/app/(paper)/(app)/meetings/actions";
import { MatterField, type FoundMatter } from "@/components/calendar/matter-field";
import { useShell } from "@/components/shell/shell-context";
import { Button, Dialog } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { MeetingDetail } from "@/server/meetings/queries";
import type { MeetingSharing } from "@/server/meetings/share";
import { LogTime } from "./log-time";
import { MeetingForm } from "./meeting-form";
import { ShareWithClient } from "./meeting-share";
import { MeetingSpector, type MeetingAi, type NotesOnPage } from "./meeting-spector";
import { PostToChannel } from "./post-to-channel";

/*
 * The meeting's right panel (redesign R3): Spector on its notes, where it's filed, then what to do with it next. It
 * opens in Docs as a memo to file, its link goes to the matter's channel, its follow-up goes on Calendar with the same
 * people and matter, and its client sees it in their portal, recap and all, when someone shares it (R4). The person's
 * own time on it goes on Invoicing's Time page. On a wide screen the panel sits beside the notes; on a narrow one, under them.
 */
export function MeetingPanel({
  meeting: m,
  sharing,
  recordsTime,
  ai,
  notes,
  viewerId,
  members,
  now,
  confirmMove,
  className,
}: {
  meeting: MeetingDetail;
  ai: MeetingAi;
  notes: NotesOnPage;
  viewerId: string;
  members: { id: string; name: string }[];
  /** Null when it can't be told how it's shared: sharing isn't offered then. */
  sharing: MeetingSharing | null;
  /** Staff record no time, so it isn't offered to them. */
  recordsTime: boolean;
  now: string;
  confirmMove: () => Promise<boolean>;
  className?: string;
}) {
  return (
    <aside aria-label="File and share" className={cn("flex flex-col gap-1", className)}>
      <MeetingSpector meeting={m} ai={ai} notes={notes} viewerId={viewerId} members={members} headingClass={HEADING} />
      <h2 className={HEADING}>Filed</h2>
      <Filed meeting={m} now={now} confirmMove={confirmMove} />
      {/* All of it changes the matter or the client, so not for somebody who can only look at it. */}
      {m.viewOnly ? null : (
        <>
          <h2 className={cn(HEADING, "mt-4")}>Share and move</h2>
          {sharing ? <ShareWithClient meeting={m} sharing={sharing} drafts={ai.recap} settle={notes.settle} now={now} actionClass={ACTION} subClass={SUB} /> : null}
          <OpenInDocs meeting={m} />
          <PostToChannel meeting={m} viewerId={viewerId} actionClass={ACTION} subClass={SUB} />
          {recordsTime ? <LogTime meeting={m} viewerId={viewerId} actionClass={ACTION} subClass={SUB} /> : null}
          <FollowUp meeting={m} />
        </>
      )}
    </aside>
  );
}

const HEADING = "px-2.5 pb-1 text-xs font-semibold tracking-wide text-muted uppercase";
const ACTION =
  "group flex w-full items-start gap-2.5 rounded-md px-2.5 py-2 text-left text-ink hover:bg-surface-strong focus-visible:outline-2 focus-visible:outline-cta disabled:cursor-not-allowed disabled:hover:bg-transparent";
// Darker with the row, whose hover colour is too close to the muted one to read by.
const SUB = "mt-0.5 block text-xs leading-4 font-normal text-muted group-hover:text-ink-2 group-disabled:text-muted";

/** Where the meeting is filed, and, for its organizer, a way to file or move it. */
function Filed({
  meeting: m,
  now,
  confirmMove,
}: {
  meeting: MeetingDetail;
  now: string;
  confirmMove: () => Promise<boolean>;
}) {
  const { notify } = useShell();
  const [picking, setPicking] = useState(false);
  const [matter, setMatter] = useState<FoundMatter | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const started = Date.parse(m.startsAt) <= Date.parse(now);
  const filedAt = m.matter
    ? { href: `/matters/${m.matter.id}`, name: m.matter.name }
    : m.client
      ? { href: `/clients/${m.client.id}`, name: m.client.name }
      : null;
  const where = m.matter
    ? `On the matter's timeline${m.client ? ` and ${m.client.name}'s client record` : ""}`
    : m.client
      ? `On ${m.client.name}'s client record`
      : null;

  const file = () =>
    start(async () => {
      if (!matter) return setError("Choose a matter");
      let r = await fileMeeting(m.id, matter.id);
      if (!r.ok && r.confirmMove) {
        if (!(await confirmMove())) return;
        r = await fileMeeting(m.id, matter.id, { moveConfirmed: true });
      }
      if (!r.ok) return setError(r.message);
      setPicking(false);
      setMatter(null);
      setError(null);
      notify(`Filed under ${matter.name}`);
    });

  return (
    <div className="rounded-lg border border-line bg-paper px-3 py-2.5 text-[13px] leading-[18px]">
      {filedAt ? (
        <div className="flex items-center gap-1.5 font-medium text-ink">
          <Check aria-hidden className="size-3.5 shrink-0 text-ok" />
          <Link href={filedAt.href} className="min-w-0 truncate hover:underline">
            {filedAt.name}
          </Link>
          {m.mine && !picking ? (
            <button
              type="button"
              className="ml-auto shrink-0 text-xs font-normal text-cta-ink hover:underline"
              onClick={() => setPicking(true)}
            >
              Change<span className="sr-only"> where it&rsquo;s filed</span>
            </button>
          ) : null}
        </div>
      ) : (
        <div className="font-medium text-ink">Not filed</div>
      )}
      <p className="mt-0.5 text-muted">
        {where
          ? `${where}${started ? "." : ", once it starts."}`
          : m.mine
            ? "File it under a matter, and it shows on the matter's timeline and the client's record."
            : `Only ${m.organizer.name} can file it.`}
      </p>
      {picking ? (
        <div className="mt-2.5 flex flex-col gap-2">
          <MatterField matter={matter} onChange={setMatter} error={error} />
          <div className="flex justify-end gap-2">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setPicking(false);
                setMatter(null);
                setError(null);
              }}
            >
              Cancel
            </Button>
            <Button size="sm" variant="primary" onClick={file} disabled={pending}>
              {pending ? "Filing…" : filedAt ? "Move" : "File"}
            </Button>
          </div>
        </div>
      ) : !filedAt && m.mine ? (
        <Button size="sm" variant="secondary" className="mt-2.5" onClick={() => setPicking(true)}>
          File it
        </Button>
      ) : null}
    </div>
  );
}

/** The meeting as a memo to file, opened in Docs. A memo is kept with its client, so an unfiled meeting can't yet. */
function OpenInDocs({ meeting: m }: { meeting: MeetingDetail }) {
  const router = useRouter();
  const { notify } = useShell();
  const [pending, start] = useTransition();
  const filed = Boolean(m.client);
  return (
    <button
      type="button"
      className={ACTION}
      disabled={!filed || pending}
      onClick={() =>
        start(async () => {
          const r = await openMemoInDocs(m.id);
          if (r.ok) router.push(`/docs/${r.id}`);
          else notify(r.message);
        })
      }
    >
      <FileText
        aria-hidden
        className={cn("mt-0.5 size-4 shrink-0", filed ? "text-ink-2" : "text-muted")}
      />
      <span className={cn("text-[13px] font-medium", !filed && "text-muted")}>
        {pending ? "Making the memo…" : "Open in Docs"}
        <span className={SUB}>
          {filed
            ? "As a memo to file, in the same editor. Private notes stay out."
            : "File the meeting first: a memo is kept with its client."}
        </span>
      </span>
    </button>
  );
}

/** The follow-up: a week later at the same time by default, with the same matter and people. */
function FollowUp({ meeting: m }: { meeting: MeetingDetail }) {
  const router = useRouter();
  const { notify } = useShell();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={ACTION} onClick={() => setOpen(true)}>
        <CalendarPlus aria-hidden className="mt-0.5 size-4 shrink-0 text-ink-2" />
        <span className="text-[13px] font-medium">
          Schedule the follow-up
          <span className={SUB}>Calendar, with the same people and matter.</span>
        </span>
      </button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Schedule the follow-up"
        description="It goes on Calendar with the firm's people invited, and its meeting keeps everyone from this one, guests included."
      >
        {open ? (
          <MeetingForm
            submitLabel="Schedule"
            draft={{
              title: followUpTitle(m.title),
              ...followUpFields(m, m.timeZone),
              timeZone: m.timeZone,
              matter:
                m.matter && m.client
                  ? { id: m.matter.id, name: m.matter.name, clientName: m.client.name }
                  : null,
              client: m.matter ? null : m.client,
            }}
            onCancel={() => setOpen(false)}
            onSave={async (input) => {
              const r = await scheduleFollowUp(m.id, input);
              if (!r.ok) return r;
              setOpen(false);
              if (r.left.length)
                notify(
                  `${new Intl.ListFormat("en").format(r.left)} ${r.left.length === 1 ? "wasn't" : "weren't"} invited: ${
                    input.matterId ? "they can't open this matter" : input.clientId ? "they can't open this client" : "they've left the firm"
                  }.`,
                );
              if (r.id) router.push(`/meetings/${r.id}`);
              else
                notify(
                  "The follow-up is on Calendar, but its people weren't copied. Add them on its meeting.",
                );
              return { ok: true };
            }}
          />
        ) : null}
      </Dialog>
    </>
  );
}
