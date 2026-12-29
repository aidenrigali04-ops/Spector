"use client";

import type { FollowUpAnswer, FollowUpDraft } from "@spector/core";
import { Check, Mail, Sparkles, Square } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { useAsking } from "@/components/ai/asking";
import { NotRead, RecordLinks } from "@/components/ai/record-links";
import { Dropped } from "@/components/ai/spector-frame";
import { SpectorMark } from "../brand/logos";
import { mailTo, openMail } from "../portal/mail-link";
import { Button, DialogClose, Field, Input, Sheet, Textarea } from "../ui";
import { QuickAction } from "./record-frame";

/*
 * Email, among a client's or a contact's quick actions (M1, Slice 6). It opens a sheet to write in, and Spector can draft
 * what follows the latest call, meeting or note when someone presses for it. The message goes to their own mail app, and
 * they send it there: Spector sends nothing. What's written is kept while the page is open. Where Spector can't draft (the
 * client said no to AI use, or it isn't on), Email is a link to the mail app, as it was.
 */

/** What a mail app surely takes from a link. A longer message is copied, to be pasted. */
export const MAIL_LINK_MAX = 1900;
const SUBJECT_MAX = 200;
const MESSAGE_MAX = 10_000;

interface Written {
  subject: string;
  message: string;
}
const BLANK: Written = { subject: "", message: "" };
const isBlank = (w: Written) => !w.subject.trim() && !w.message.trim();
const same = (a: Written, b: Written) => a.subject === b.subject && a.message === b.message;

type Drafted = FollowUpAnswer & { draft: Extract<FollowUpDraft, { status: "drafted" }> };

const SAYS: Record<Exclude<FollowUpDraft["status"], "drafted">, string> = {
  empty: "There's no call, meeting or note to write from yet.",
  nothing: "Spector found nothing in the latest note for them.",
  unbacked: "Spector wrote something, but couldn't show where it comes from, so it isn't shown.",
  refused: "Spector couldn't draft this email.",
};

export function EmailAction({
  object,
  id,
  name,
  email,
  viewerId,
  drafts,
}: {
  object: "client" | "person";
  id: string;
  name: string;
  email: string | null;
  viewerId: string;
  /** Spector can draft it. */
  drafts: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [written, setWritten] = useState<Written>(BLANK);
  /** The draft that was put in, and what Spector said of it. */
  const [drafted, setDrafted] = useState<Drafted | null>(null);
  const button = useRef<HTMLButtonElement | null>(null);
  if (!email || !drafts) return <QuickAction Icon={Mail} label="Email" href={email ? `mailto:${email}` : undefined} unavailable="No email on file" />;
  return (
    <>
      <QuickAction
        Icon={Mail}
        label="Email"
        onClick={(el) => {
          button.current = el;
          setOpen(true);
        }}
      />
      <EmailSheet
        about={{ object, id, name, email, viewerId }}
        open={open}
        onOpenChange={setOpen}
        opener={button}
        written={written}
        onWrite={(change) => {
          const next = { ...written, ...change };
          setWritten(next);
          if (isBlank(next)) setDrafted(null);
        }}
        drafted={drafted}
        onDraft={(d) => {
          setDrafted(d);
          setWritten({ subject: d.draft.subject, message: d.draft.text });
        }}
      />
    </>
  );
}

function EmailSheet({
  about: { object, id, name, email, viewerId },
  open,
  onOpenChange,
  opener,
  written,
  onWrite,
  drafted,
  onDraft,
}: {
  about: { object: "client" | "person"; id: string; name: string; email: string; viewerId: string };
  open: boolean;
  onOpenChange: (open: boolean) => void;
  opener: React.RefObject<HTMLButtonElement | null>;
  written: Written;
  onWrite: (change: Partial<Written>) => void;
  drafted: Drafted | null;
  onDraft: (drafted: Drafted) => void;
}) {
  const message = useRef<HTMLTextAreaElement>(null);
  /** What came of opening or copying it. */
  const [said, setSaid] = useState<string | null>(null);
  const copy = () =>
    navigator.clipboard.writeText(written.message).then(
      () => true,
      () => false,
    );
  const send = async () => {
    const link = mailTo(email, written.subject, written.message.replace(/\r?\n/g, "\r\n"));
    if (link.length <= MAIL_LINK_MAX) {
      openMail(link);
      return setSaid("It's in your mail app. Send it from there.");
    }
    const copied = await copy();
    openMail(mailTo(email, written.subject));
    setSaid(copied ? "The message is too long for your mail app to take from here, so it's copied. Paste it into the email." : "The message is too long for your mail app to take from here. Select it, copy it, and paste it into the email.");
  };
  return (
    <Sheet
      open={open}
      onOpenChange={(on) => {
        setSaid(null);
        onOpenChange(on);
      }}
      title={`Email ${name}`}
      description={email}
      width={520}
      onCloseAutoFocus={(e) => {
        e.preventDefault();
        opener.current?.focus();
      }}
      footer={
        <>
          {/* On a phone the three don't fit on one line, and the sheet's own corner closes it. */}
          <DialogClose asChild>
            <Button className="max-sm:hidden">Close</Button>
          </DialogClose>
          <Button disabled={!written.message.trim()} onClick={() => void copy().then((ok) => setSaid(ok ? "Message copied." : "Couldn't copy it. Select the message and copy it."))}>
            Copy message
          </Button>
          <Button variant="primary" onClick={() => void send()}>
            Open in your mail app
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <DraftBox object={object} id={id} viewerId={viewerId} written={written} drafted={drafted} onDraft={onDraft} onDone={() => message.current?.focus()} />
        <Field label="Subject" optional>
          {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} value={written.subject} maxLength={SUBJECT_MAX} autoComplete="off" onChange={(e) => onWrite({ subject: e.currentTarget.value })} />}
        </Field>
        <Field label="Message" hint="It opens in your own mail app, and you send it from there.">
          {(ids) => <Textarea ref={message} id={ids.id} aria-describedby={ids.describedBy} value={written.message} maxLength={MESSAGE_MAX} rows={14} onChange={(e) => onWrite({ message: e.currentTarget.value })} />}
        </Field>
        <p role="status" className="-mt-2 min-h-5 text-sm text-ink-2">
          {said}
        </p>
      </div>
    </Sheet>
  );
}

/** Asks for the draft, and says what it's from and what to check. It never writes over words someone typed. */
function DraftBox({
  object,
  id,
  viewerId,
  written,
  drafted,
  onDraft,
  onDone,
}: {
  object: "client" | "person";
  id: string;
  viewerId: string;
  written: Written;
  drafted: Drafted | null;
  onDraft: (drafted: Drafted) => void;
  /** The draft is in: the keyboard goes to it. */
  onDone: () => void;
}) {
  const heading = useId();
  const { asked, now, send, stop, dismiss } = useAsking<object, FollowUpAnswer>(`${viewerId}:${object}:${id}:follow-up`, (body) => (body.draft ? (body as unknown as FollowUpAnswer) : null));
  /** Someone typed while it was being written, so it waits to be put in. */
  const [waiting, setWaiting] = useState<Drafted | null>(null);
  const as = useRef(written);
  useEffect(() => {
    as.current = written;
  }, [written]);
  // The sheet closed on it: one that came later would change words nobody is looking at.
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
  const untouched = isBlank(written) || (drafted !== null && same(written, { subject: drafted.draft.subject, message: drafted.draft.text }));
  const put = (d: Drafted) => {
    setWaiting(null);
    dismiss();
    onDraft(d);
    onDone();
  };
  const write = async () => {
    const before = as.current;
    setWaiting(null);
    await send({}, "/api/crm/follow-up", { object, id });
    if (gone.current) return;
    const came = now()?.reply;
    if (came?.status !== "read" || came.draft.status !== "drafted") return;
    const got: Drafted = { draft: came.draft, from: came.from, notRead: came.notRead };
    if (same(as.current, before)) put(got);
    else setWaiting(got);
  };
  const reply = asked?.reply;
  const asking = reply?.status === "asking";
  const not = reply?.status === "failed" ? reply.message : reply?.status === "stopped" ? "Stopped." : reply?.status === "read" && reply.draft.status !== "drafted" ? SAYS[reply.draft.status] : null;
  const settled = reply?.status === "read" ? reply : null;
  return (
    <section aria-labelledby={heading} className="flex flex-col gap-2 rounded-md border border-line px-3 py-2.5 text-sm">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <SpectorMark size={16} />
        <p className="min-w-48 flex-1 text-ink-2">
          <span id={heading} className="font-semibold text-ink">
            Draft with Spector
          </span>{" "}
          {asking ? "Reading the latest activity…" : drafted ? `Drafted from ${lower(drafted.from)}. Read it before you send it.` : "From the latest call, meeting or note."}
        </p>
        {asking ? (
          <Button size="sm" onClick={stop}>
            <Square aria-hidden className="size-3 fill-current" /> Stop
          </Button>
        ) : waiting ? (
          <Button size="sm" variant="secondary" onClick={() => put(waiting)}>
            <Check aria-hidden className="size-3.5" />
            Use the draft instead
          </Button>
        ) : untouched && !(reply?.status === "failed" && reply.final) ? (
          <Button size="sm" variant="secondary" onClick={() => void write()}>
            <Sparkles aria-hidden className="size-3.5" />
            {drafted ? "Draft again" : not ? "Try again" : "Draft it"}
          </Button>
        ) : null}
      </div>
      <div aria-live="polite" className="flex flex-col gap-1.5 empty:hidden">
        {waiting ? <p className="text-ink-2">You wrote something first, so the draft wasn&apos;t put in.</p> : null}
        {!waiting && not ? <p className="text-ink-2">{not}</p> : null}
        {!waiting && settled?.draft.status === "nothing" ? <LeftOut lines={settled.draft.leftOut} /> : null}
        {settled && settled.draft.status !== "drafted" ? <NotRead notRead={settled.notRead} /> : null}
        {drafted && !asking && !not ? <Checks drafted={drafted} /> : null}
        {!untouched && !drafted && !waiting && !asking ? <p className="text-xs text-muted">To have Spector draft it, empty the subject and the message.</p> : null}
      </div>
    </section>
  );
}

const lower = (from: string | null) => (from ? from.charAt(0).toLowerCase() + from.slice(1) : "what's on file");

function Checks({ drafted: { draft, notRead } }: { drafted: Drafted }) {
  return (
    <>
      {draft.records.length ? (
        <p className="flex flex-wrap items-baseline gap-x-3 text-xs leading-6 text-muted">
          It also uses
          <RecordLinks records={draft.records} />
        </p>
      ) : null}
      <LeftOut lines={draft.leftOut} />
      <Dropped count={draft.dropped} />
      {draft.notThere.length ? <p className="text-xs text-chip-warn-ink">Taken out, since nothing on file says it: {draft.notThere.join(", ")}</p> : null}
      <NotRead notRead={notRead} />
    </>
  );
}

/** What was kept from the client, so that whoever sends it can see that it was. */
const LeftOut = ({ lines }: { lines: readonly string[] }) =>
  lines.length ? (
    <details className="text-xs text-muted">
      <summary className="cursor-pointer rounded-sm py-1 focus-visible:outline-2 focus-visible:outline-cta">{`Kept out as the firm's own: ${lines.length} ${lines.length === 1 ? "line" : "lines"}`}</summary>
      <ul className="mt-1 flex list-disc flex-col gap-1 pl-5">
        {lines.map((l, i) => (
          <li key={i} className="break-words text-ink-2">
            {l}
          </li>
        ))}
      </ul>
    </details>
  ) : null;
