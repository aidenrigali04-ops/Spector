"use client";

import { addDays, yearDate } from "@spector/core";
import { checkWords, dayRange, lastOpen, REQUEST_DAYS, REQUEST_DAYS_MAX, type DaySpan, type RequestNoteKind } from "@spector/core/portal";
import { clsx } from "clsx";
import { FileText, MoreHorizontal } from "lucide-react";
import Link from "next/link";
import { DropdownMenu } from "radix-ui";
import { useId, useState } from "react";
import { answerClient, askedLink, keepOpen, stopAskingClient } from "@/app/(paper)/(app)/clients/request-actions";
import type { AskedFile, AskLink, AskResult, PortalAsked } from "@/server/portal/asks";
import { ReasonDialog } from "../crm/reason-dialog";
import type { Run } from "../crm/use-run";
import { useShell } from "../shell/shell-context";
import { Button, Dialog, DialogClose, Field, floating, IconButton, Input, menuItem } from "../ui";
import { RequestLinkDialog } from "./pass-on";
import { portalPeopleChanged } from "./readers";

/*
 * What a client was asked for in the portal, under the thing the matter waits for: how it stands, what they said, and the
 * files they sent with what was found in each. A file is filed in the matter's Records once an attorney accepts it.
 */

const LINK = "rounded-sm font-medium text-cta-ink underline-offset-2 hover:underline";
const THEIRS: readonly RequestNoteKind[] = ["files", "answer", "none", "help"];

const ranOut = (a: PortalAsked, now: string) => a.state === "theirs" && Date.parse(a.open_until) <= Date.parse(now);

/** How it stands while it's with the client, in a word or two. */
export function askedStanding(a: PortalAsked, now: string): [string, "warn" | "blue"] {
  if (a.state === "help") return ["Needs help", "warn"];
  if (a.state === "none") return [a.wants === "file" ? "Doesn't have it" : "Doesn't know", "warn"];
  return ranOut(a, now) ? ["Ran out", "warn"] : ["Asked", "blue"];
}

export function AskedDetails({
  asked: a,
  label,
  matterId,
  nameOf,
  canReview,
  timeZone,
  now,
}: {
  asked: PortalAsked;
  /** What the matter calls it, which can differ from what they were asked for. */
  label: string;
  matterId: string;
  nameOf: (id: string | null) => string | null;
  /** Lawyers make links. */
  canReview: boolean;
  timeZone: string;
  now: string;
}) {
  const date = (at: string | Date) => yearDate(new Date(at), new Date(now), timeZone);
  const span = a.from && a.to ? { from: a.from, to: a.to } : null;
  const theirs = a.state === "theirs";
  const over = a.state === "accepted" || a.state === "closed";
  const asker = nameOf(a.asked_by);
  const until = date(lastOpen(a.open_until));
  // Done with, what they said is what's worth reading; before that, whatever was said last.
  const main = (over ? a.notes.filter((n) => THEIRS.includes(n.kind)) : a.notes).at(-1);
  const rest = a.notes.filter((n) => n !== main);
  const did = (kind: RequestNoteKind, by: string | null): string => {
    switch (kind) {
      case "files":
        return `${a.person} sent files`;
      case "answer":
        return `${a.person} answered`;
      case "none":
        return `${a.person} ${a.wants === "file" ? "doesn't have it" : "doesn't know"}`;
      case "help":
        return `${a.person} needs help`;
      case "reply":
        return `${nameOf(by) ?? "The firm"} answered`;
      case "sent_back":
        return `${nameOf(by) ?? "The firm"} sent it back`;
      case "accepted":
        return `${nameOf(by) ?? "The firm"} accepted it`;
    }
  };
  return (
    <div className="mt-1.5 flex flex-col gap-1.5 border-l-2 border-line pl-3">
      <p className="text-xs text-muted">
        {[
          `Asked ${a.person}${a.what === label ? "" : ` for “${a.what}”`} ${date(a.asked_at)}${asker ? ` by ${asker}` : ""}`,
          span && dayRange(span.from, span.to),
          theirs && (a.opened_at ? `opened ${date(a.opened_at)}` : a.been ? "not opened yet" : "hasn't used their link yet"),
          theirs && (ranOut(a, now) ? `ran out ${until}` : `open until ${until}`),
          a.state === "closed" && "not asked any more",
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
      {!over && a.off ? (
        <p className="text-xs text-warn">{a.person} doesn&apos;t have the portal any more.</p>
      ) : !over && a.been && !a.shows && a.state !== "sent" ? (
        <p className="text-xs text-warn">
          They can&apos;t see it there: whoever made their link can&apos;t open this matter. {canReview ? "Get a new link and pass it on." : "An attorney can get them a new link."}
        </p>
      ) : null}
      {main ? <Said title={`${did(main.kind, main.by)} ${date(main.at)}`} body={main.body} /> : null}
      {a.files.length ? (
        <ul aria-label={`Files from ${a.person}`} className="flex flex-col gap-1.5">
          {a.files.map((f) => (
            <SentFile key={f.id} file={f} matterId={matterId} asked={span} accepted={a.state === "accepted"} />
          ))}
        </ul>
      ) : null}
      {rest.length || a.example ? (
        <details>
          <summary className={clsx("w-fit cursor-pointer text-xs", LINK)}>{rest.length ? "What was asked and said before" : "What they were told"}</summary>
          <div className="mt-1.5 flex flex-col gap-1.5">
            {a.example ? <Said title={a.wants === "file" ? "What it should show" : "What they need to know"} body={a.example} /> : null}
            {rest.map((n) => (
              <Said key={`${n.kind}-${n.at}`} title={`${did(n.kind, n.by)} ${date(n.at)}`} body={n.body} />
            ))}
          </div>
        </details>
      ) : null}
    </div>
  );
}

function Said({ title, body }: { title: string; body: string | null }) {
  return (
    <div>
      <p className="text-xs text-muted">{title}</p>
      {body ? <p className="text-sm break-words whitespace-pre-line text-ink">{body}</p> : null}
    </div>
  );
}

function SentFile({ file: f, matterId, asked, accepted }: { file: AskedFile; matterId: string; asked: DaySpan | null; accepted: boolean }) {
  const record = f.record ? `/matters/${matterId}/records/${f.record}` : null;
  const found = accepted ? [] : f.checks.flatMap((c) => checkWords(c, "firm", asked) ?? []);
  return (
    <li className="flex items-start gap-1.5">
      <FileText aria-hidden className="mt-0.5 size-4 shrink-0 text-icon" />
      <div className="min-w-0">
        <p className="text-sm break-words">
          {accepted && record ? (
            <Link href={record} className={LINK}>
              {f.name}
            </Link>
          ) : (
            <a href={`/api/portal/uploads/${f.id}`} target="_blank" rel="noreferrer" className={LINK}>
              {f.name}
            </a>
          )}
          {f.pages ? <span className="text-muted">{` · ${f.pages} ${f.pages === 1 ? "page" : "pages"}`}</span> : null}
        </p>
        {found.map((words) => (
          <p key={words} className="text-xs text-warn">
            {words}
          </p>
        ))}
        {!accepted && f.covers && asked ? (
          <p className="text-xs text-muted">
            They say it covers {f.covers === "all" ? "all" : "part"} of {dayRange(asked.from, asked.to)}.
          </p>
        ) : null}
        {!accepted && f.already && record ? (
          <p className="text-xs text-muted">
            The same file is{" "}
            <Link href={record} className={LINK}>
              in Records
            </Link>{" "}
            already.
          </p>
        ) : null}
      </div>
    </li>
  );
}

/** What the firm does while it's with the client: what's next in a button, and the rest behind the dots. */
export function AskedActions({
  asked: a,
  label,
  clientId,
  today,
  timeZone,
  now,
  run,
  onReceived,
}: {
  asked: PortalAsked;
  label: string;
  clientId: string;
  /** In the firm's time zone. */
  today: string;
  timeZone: string;
  now: string;
  run: Run;
  /** It came in some other way. */
  onReceived: () => void;
}) {
  const { notify } = useShell();
  const [open, setOpen] = useState<"answer" | "until" | AskLink | null>(null);
  const [getting, setGetting] = useState(false);
  const close = () => setOpen(null);
  const getLink = async () => {
    if (getting) return;
    setGetting(true);
    const r = await askedLink(a.id).catch((): AskResult => ({ ok: false, message: "Couldn't reach Spector. Check your connection and try again." }));
    setGetting(false);
    if (!r.ok) return notify(r.message, { tone: "danger" });
    portalPeopleChanged(clientId);
    setOpen(r.link);
  };
  return (
    <>
      {a.state === "help" || a.state === "none" ? (
        <Button size="xs" variant="secondary" onClick={() => setOpen("answer")} aria-label={`Answer ${a.person} about ${label}`}>
          Answer
        </Button>
      ) : null}
      {ranOut(a, now) ? (
        <Button size="xs" variant="secondary" onClick={() => setOpen("until")} aria-label={`Keep open longer: ${label}`}>
          Keep open longer
        </Button>
      ) : null}
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <IconButton label={`More for ${label}, asked of ${a.person}`} size="sm" disabled={getting}>
            <MoreHorizontal aria-hidden />
          </IconButton>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content align="end" sideOffset={4} className={clsx(floating, "min-w-48")}>
            <DropdownMenu.Item className={menuItem} onSelect={() => void getLink()}>
              Get their link
            </DropdownMenu.Item>
            <DropdownMenu.Item className={menuItem} onSelect={() => setOpen("until")}>
              Change how long it&apos;s open
            </DropdownMenu.Item>
            <DropdownMenu.Item className={menuItem} onSelect={onReceived}>
              Received another way
            </DropdownMenu.Item>
            <DropdownMenu.Item className={menuItem} onSelect={() => void run(() => stopAskingClient(a.id), `Stopped asking ${a.person}`)}>
              Stop asking
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      <ReasonDialog
        open={open === "answer"}
        onOpenChange={(o) => setOpen(o ? "answer" : null)}
        title={`Answer ${a.person}`}
        label="Your answer"
        hint="They read it in the portal, and can send what you asked for from there."
        submit="Answer"
        onSubmit={(words) => run(() => answerClient(a.id, words), `${a.person} can read your answer in the portal`)}
      />
      {open === "until" ? <UntilDialog asked={a} today={today} timeZone={timeZone} run={run} onClose={close} /> : null}
      {open && typeof open === "object" ? <RequestLinkDialog link={open} timeZone={timeZone} onClose={close} /> : null}
    </>
  );
}

function UntilDialog({ asked: a, today, timeZone, run, onClose }: { asked: PortalAsked; today: string; timeZone: string; run: Run; onClose: () => void }) {
  const form = useId();
  const ends = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(lastOpen(a.open_until));
  const usual = addDays(today, REQUEST_DAYS);
  const [day, setDay] = useState(ends > usual ? ends : usual);
  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
      title="How long it's open"
      description={`${a.person} can answer until the end of the day you pick.`}
      footer={
        <>
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button variant="primary" type="submit" form={form} disabled={!day}>
            Save
          </Button>
        </>
      }
    >
      <form
        id={form}
        noValidate
        onSubmit={async (e) => {
          e.preventDefault();
          if (day && (await run(() => keepOpen(a.id, day), `${a.person} has longer to answer`))) onClose();
        }}
      >
        <Field label="Open until">
          {(ids) => <Input id={ids.id} type="date" value={day} min={addDays(today, 1)} max={addDays(today, REQUEST_DAYS_MAX)} onChange={(e) => setDay(e.currentTarget.value)} />}
        </Field>
      </form>
    </Dialog>
  );
}
