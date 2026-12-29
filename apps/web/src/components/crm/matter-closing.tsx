"use client";

import { clsx } from "clsx";
import { ChevronDown, ChevronLeft, Circle, CircleCheck } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { answerClosingCheck, closeMatter, giveClosingCheck, reopenMatter } from "@/app/(paper)/(app)/matters/[id]/closing/actions";
import { askedWords, checkLines, checkSubject, checkTitle, isAsked, leaveWords, leftText, type ClosingCheck, type ClosingLine, type PastClosing } from "@/lib/closing";
import type { MatterClosing } from "@/server/crm/closing";
import { Button, Callout, Menu, MenuContent, MenuRadioGroup, MenuRadioItem, MenuTrigger, Skeleton } from "../ui";
import { ReasonDialog } from "./reason-dialog";
import { useRun, type Run } from "./use-run";

/*
 * Closing a matter (O: Firm operations, slice 5). What each product still has open comes first, each with where to
 * deal with it; what's settled is listed under it. A lawyer may leave something open with a reason, which covers
 * what was there when they said so, so all of it is listed with the question. The database reads everything again
 * when the matter closes.
 */

const linkClass = "rounded-sm text-cta-ink underline-offset-[3px] hover:underline";

const dayText = (iso: string, timeZone: string) => new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone }).format(new Date(iso));

function Frame({ back, title, children }: { back: { href: string; label: string }; title: string; children: React.ReactNode }) {
  return (
    <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-[760px] flex-col gap-6 px-4 pt-4 pb-12 md:px-8">
        <div>
          <Link href={back.href} className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
            <ChevronLeft aria-hidden className="size-4" />
            {back.label}
          </Link>
          <h1 id="closing-title" tabIndex={-1} className="mt-2 text-xl font-semibold text-ink outline-none">
            {title}
          </h1>
        </div>
        {children}
      </div>
    </div>
  );
}

export function MatterClosingView({ data, viewerId, timeZone, now }: { data: MatterClosing; viewerId: string; timeZone: string; now: string }) {
  const { matter } = data;
  const back = { href: `/matters/${matter.id}`, label: `${matter.number} · ${matter.name}` };
  // Closed or opened again here, the button that did it is gone: the keyboard goes to the new page's title.
  const shown = useRef(matter.status);
  useEffect(() => {
    if (shown.current === matter.status) return;
    shown.current = matter.status;
    if (document.activeElement === document.body) document.getElementById("closing-title")?.focus();
  }, [matter.status]);
  if (matter.status === "closed") return <Closed data={data} back={back} timeZone={timeZone} />;
  if (!data.checks.length) {
    return (
      <Frame back={back} title="Close this matter">
        <p className="text-sm text-ink-2">
          This matter isn&apos;t open yet, so there&apos;s nothing to close. To turn it down, move it to Closed on{" "}
          <Link href={back.href} className={linkClass}>
            its record
          </Link>
          .
        </p>
      </Frame>
    );
  }
  return <Checklist data={data} back={back} viewerId={viewerId} timeZone={timeZone} now={now} />;
}

function Checklist({ data, back, viewerId, timeZone, now }: { data: MatterClosing; back: { href: string; label: string }; viewerId: string; timeZone: string; now: string }) {
  const { matter, client, checks, mayClose } = data;
  const { run, busy } = useRun();
  const open = checks.filter((c) => c.state === "open");
  const settled = checks.filter((c) => c.state !== "open");
  const left = leftText(checks);

  // A row that's settled leaves with the button that was pressed: the keyboard goes to what's next.
  const next = useRef<HTMLHeadingElement>(null);
  const finish = useRef<HTMLButtonElement>(null);
  const moved = useRef(false);
  const act: Run = async (action, done) => {
    const ok = await run(action, done);
    if (ok) moved.current = true;
    return ok;
  };
  useEffect(() => {
    if (!moved.current || document.activeElement !== document.body) return;
    moved.current = false;
    (open.length ? next.current : finish.current)?.focus();
  }, [open.length, settled.length]);

  return (
    <Frame back={back} title="Close this matter">
      <p className="-mt-4 text-sm text-ink-2">
        Closing marks the work as done. It deletes no files, cancels no dates and moves no money, and {client.name}&apos;s other matters stay as they are. Its channel in Messages is archived, with its history.
      </p>

      {open.length ? (
        <section aria-labelledby="closing-left" className="flex flex-col gap-2">
          <h2 ref={next} id="closing-left" tabIndex={-1} className="text-base font-semibold text-ink outline-none">
            Left to settle
          </h2>
          <ul className="divide-y divide-line rounded-md border border-line bg-card">
            {open.map((c) => (
              <OpenCheck key={c.kind} check={c} data={data} viewerId={viewerId} timeZone={timeZone} now={now} run={act} busy={busy} />
            ))}
          </ul>
        </section>
      ) : null}

      {settled.length ? (
        <section aria-labelledby="closing-settled" className="flex flex-col gap-2">
          <h2 id="closing-settled" className="text-base font-semibold text-ink">
            Settled
          </h2>
          <ul className="flex flex-col gap-1.5">
            {settled.map((c) => (
              <li key={c.kind} className="flex items-start gap-2 text-sm">
                <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-ok" />
                <div className="min-w-0 flex-1">
                  <span className="text-ink">{checkTitle(c)}</span>
                  <Said check={c} timeZone={timeZone} />
                </div>
                {mayClose && c.answers.length ? (
                  <Button
                    variant="ghost"
                    size="xs"
                    disabled={busy}
                    aria-label={`Take back: ${checkTitle(c)}`}
                    onClick={() => act(() => answerClosingCheck({ matterId: matter.id, kind: c.kind, answer: "taken_back" }), "Taken back")}
                  >
                    Take back
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {mayClose ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button ref={finish} variant="primary" disabled={Boolean(left)} loading={busy && !left} onClick={() => run(() => closeMatter(matter.id), "Matter closed")}>
            Close matter
          </Button>
          <p role="status" className="text-sm text-muted">
            {left ?? "Everything is settled."}
          </p>
        </div>
      ) : (
        <p className="text-sm text-muted">A lawyer on this matter closes it.</p>
      )}
      <History past={data.history} timeZone={timeZone} />
    </Frame>
  );
}

/** What a person said about a check, in their words. */
function Said({ check, timeZone }: { check: Pick<ClosingCheck, "answers">; timeZone: string }) {
  if (!check.answers.length) return null;
  return (
    <>
      {check.answers.map((a) => (
        <p key={a.at} className="text-xs text-muted">
          {a.note ? <>&ldquo;{a.note}&rdquo; </> : null}
          {a.by ?? "Someone no longer at the firm"}, {dayText(a.at, timeZone)}
        </p>
      ))}
    </>
  );
}

/** Who has to deal with it: what this reader can't open, or a hold, which only some may release. */
function whoText(c: ClosingCheck): string | null {
  if (c.kind === "hold") return "An owner or admin releases it, from the matter's Actions menu.";
  if (c.open === null) return "Someone who sees billing settles this.";
  if (!c.hidden) return null;
  const n = c.hidden;
  // Why the reader can't open one of these isn't said: that would tell them of a contact behind a wall.
  if (c.kind === "tasks") return n === 1 ? "One is for a colleague to finish." : `${n} are for colleagues to finish.`;
  if (c.kind === "waiting") return n === 1 ? "One is for a colleague to settle." : `${n} are for colleagues to settle.`;
  if (c.kind === "dates") return n === 1 ? "One is private to a colleague, who has to finish it or take it off this matter." : `${n} are private to colleagues, who have to finish them or take them off this matter.`;
  if (c.kind === "billing") return n === 1 ? "A colleague's timer is on this matter. They have to stop it." : `${n} colleagues' timers are on this matter. They have to stop them.`;
  return "Whoever is being covered for, or an admin, has to end it.";
}

/** How many of a check's items the page shows before it's asked for the rest. */
const FEW = 6;

function OpenCheck({
  check: c,
  data,
  viewerId,
  timeZone,
  now,
  run,
  busy,
}: {
  check: ClosingCheck;
  data: MatterClosing;
  viewerId: string;
  timeZone: string;
  now: string;
  run: Run;
  busy: boolean;
}) {
  const [asking, setAsking] = useState(false);
  const [all, setAll] = useState(false);
  const { matter, mayClose, people } = data;
  const title = checkTitle(c);
  const asked = isAsked(c.kind) ? askedWords(c.kind) : null;
  const lines = asked ? [] : checkLines(c, matter.id, { timeZone, now });
  const who = asked ? null : whoText(c);
  const leave = leaveWords(c.kind);
  const canLeave = mayClose && lines.some((l) => !l.covered);
  const answer = (kind: "done" | "not_needed" | "exception", why = "") => () => answerClosingCheck({ matterId: matter.id, kind: c.kind, answer: kind, why, seen: c.seen });

  return (
    <li className="flex items-start gap-2.5 px-4 py-3">
      <Circle aria-hidden className="mt-0.5 size-4 shrink-0 text-icon" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-start justify-between gap-x-3">
          <h3 className="text-sm font-medium text-ink">{title}</h3>
          <Owner check={c} title={title} people={mayClose ? people : []} run={run} matterId={matter.id} />
        </div>
        {asked ? <p className="mt-0.5 text-sm text-muted">{asked.help}</p> : null}
        {lines.length ? (
          <ul aria-label={title} className="mt-1 flex flex-col gap-0.5">
            {(all ? lines : lines.slice(0, FEW)).map((l) => (
              <li key={l.key} className="text-sm">
                {l.href ? (
                  <Link href={l.href} className={linkClass}>
                    {l.text}
                  </Link>
                ) : (
                  <span className="text-ink-2">{l.text}</span>
                )}
                {l.detail ? <span className={l.late ? "text-danger" : "text-muted"}> · {l.detail}</span> : null}
                {l.covered ? <span className="text-muted"> · Left open</span> : null}
              </li>
            ))}
          </ul>
        ) : null}
        {lines.length > FEW ? (
          <Button variant="link" size="sm" className="mt-0.5" aria-expanded={all} aria-label={all ? `Show less of ${title}` : `Show all ${lines.length}: ${title}`} onClick={() => setAll((v) => !v)}>
            {all ? "Show less" : `Show all ${lines.length}`}
          </Button>
        ) : null}
        {who ? <p className="mt-0.5 text-sm text-muted">{who}</p> : null}
        <Said check={c} timeZone={timeZone} />

        {asked ? (
          mayClose || c.owner?.id === viewerId ? (
            <div className="mt-2 flex flex-wrap gap-2">
              <Button size="xs" disabled={busy} aria-label={`${asked.doneButton}: ${asked.ask}`} onClick={() => run(answer("done"), asked.done)}>
                {asked.doneButton}
              </Button>
              {mayClose ? (
                <Button variant="ghost" size="xs" disabled={busy} aria-label={`${asked.otherButton} ${asked.ask}`} onClick={() => setAsking(true)}>
                  {asked.otherButton}
                </Button>
              ) : null}
            </div>
          ) : null
        ) : canLeave ? (
          <Button size="xs" className="mt-2" disabled={busy} aria-label={`${leave.button}… ${title}`} onClick={() => setAsking(true)}>
            {leave.button}…
          </Button>
        ) : null}
        <ReasonDialog
          open={asking}
          onOpenChange={setAsking}
          title={asked ? asked.other : `Close with ${checkSubject(c)}?`}
          label={asked ? asked.why : "Why that's all right"}
          hint={c.kind === "billing" || c.kind === "held_money" ? "Kept with the matter, for whoever sees billing." : "Kept with the matter, for whoever can open it."}
          submit={asked ? "Save" : leave.button}
          onSubmit={(why) => run(answer(asked ? "not_needed" : "exception", why), asked ? asked.other : leave.done)}
        >
          {asked ? null : <Covered lines={lines} />}
        </ReasonDialog>
      </div>
    </li>
  );
}

/** Everything a reason covers, beside the question, so nobody signs off on what they haven't seen. */
function Covered({ lines }: { lines: ClosingLine[] }) {
  // A long one scrolls in its own box, which the keyboard can reach.
  const long = lines.length > FEW;
  return (
    <div {...(long ? { tabIndex: 0, role: "group", "aria-label": "What stays open" } : {})} className={clsx("mb-4 rounded-md border border-line px-3 py-2", long && "scroll-quiet max-h-44 overflow-y-auto")}>
      <ul className="flex flex-col gap-0.5">
        {lines.map((l) => (
          <li key={l.key} className="text-sm text-ink-2">
            {l.text}
            {l.detail ? <span className={l.late ? "text-danger" : "text-muted"}> · {l.detail}</span> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Who sees to a check. A lawyer can give it to anyone who can open the matter. */
function Owner({ check: c, title, people, run, matterId }: { check: ClosingCheck; title: string; people: MatterClosing["people"]; run: Run; matterId: string }) {
  const name = c.owner?.name ?? "Nobody";
  if (!people.length) return <span className="text-xs text-muted">{name}</span>;
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button variant="ghost" size="xs" className="-mr-2 text-muted" aria-label={`${name} sees to ${title}. Give it to someone else`}>
          {name}
          <ChevronDown aria-hidden />
        </Button>
      </MenuTrigger>
      <MenuContent align="end">
        <MenuRadioGroup
          value={c.owner?.id ?? ""}
          onValueChange={(id) => run(() => giveClosingCheck({ matterId, kind: c.kind, memberId: id }), `Given to ${people.find((p) => p.id === id)?.name ?? "them"}`)}
        >
          {people.map((p) => (
            <MenuRadioItem key={p.id} value={p.id}>
              {p.name}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
}

function Closed({ data, back, timeZone }: { data: MatterClosing; back: { href: string; label: string }; timeZone: string }) {
  const { matter, history, mayClose, closedOn, wasOpen } = data;
  const { run } = useRun();
  const [asking, setAsking] = useState(false);
  const last = history[0]?.state === "closed" ? history[0] : null;
  const on = closedOn ? ` on ${dayText(`${closedOn}T12:00:00Z`, "UTC")}` : "";
  if (!wasOpen) {
    return (
      <Frame back={back} title="This matter is closed">
        <p className="-mt-4 text-sm text-ink-2">
          It closed{on} without ever being open. To take it up again, move it to another stage on{" "}
          <Link href={back.href} className={linkClass}>
            its record
          </Link>
          .
        </p>
      </Frame>
    );
  }
  return (
    <Frame back={back} title="This matter is closed">
      <div className="-mt-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-2">
          {last
            ? `${last.closedBy ?? "Someone no longer at the firm"} closed it on ${dayText(last.closedAt, timeZone)}.`
            : `It closed${on}, before matters had a closing list.`}
        </p>
        {mayClose ? (
          <Button size="sm" onClick={() => setAsking(true)}>
            Reopen matter…
          </Button>
        ) : null}
      </div>
      {last ? <Outcome closing={last} timeZone={timeZone} heading="How it closed" /> : null}
      <History past={last ? history.slice(1) : history} timeZone={timeZone} />
      <ReasonDialog
        open={asking}
        onOpenChange={setAsking}
        title={`Reopen ${matter.name}?`}
        label="Why it's open again"
        hint={`Kept with the matter. ${last ? "It goes back to the stage its work was in" : "Its work starts again at the first stage"}, and its channel in Messages opens again.`}
        submit="Reopen matter"
        onSubmit={(why) => run(() => reopenMatter(matter.id, why), "Matter reopened")}
      />
    </Frame>
  );
}

function Outcome({ closing, timeZone, heading }: { closing: PastClosing; timeZone: string; heading: string }) {
  if (!closing.outcome) return null;
  return (
    <section aria-labelledby={`closing-${closing.version}`} className="flex flex-col gap-2">
      <h2 id={`closing-${closing.version}`} className="text-base font-semibold text-ink">
        {heading}
      </h2>
      <ul className="flex flex-col gap-1.5">
        {closing.outcome.map((o) => (
          <li key={o.kind} className="flex items-start gap-2 text-sm">
            <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-ok" />
            <div className="min-w-0 flex-1">
              <span className="text-ink">{checkTitle({ ...o, groups: [] })}</span>
              {o.left.length ? (
                <p className="text-xs text-ink-2">
                  {o.left.join("; ")}
                  {o.open !== null && o.open > o.left.length ? `; and ${o.open - o.left.length} more` : ""}
                </p>
              ) : null}
              <Said check={o} timeZone={timeZone} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** The closings that were undone. */
function History({ past, timeZone }: { past: PastClosing[]; timeZone: string }) {
  if (!past.length) return null;
  const who = (name: string | null) => name ?? "someone no longer at the firm";
  return (
    <section aria-labelledby="closing-earlier" className="flex flex-col gap-2">
      <h2 id="closing-earlier" className="text-base font-semibold text-ink">
        Earlier
      </h2>
      <ul className="flex flex-col gap-2">
        {past.map((p) => (
          <li key={p.version} className="text-sm text-ink-2">
            Closed on {dayText(p.closedAt, timeZone)}
            {p.outcome ? ` by ${who(p.closedBy)}` : ""}
            {p.reopenedAt ? `, and reopened on ${dayText(p.reopenedAt, timeZone)} by ${who(p.reopenedBy)}` : ""}.
            {p.reopenReason ? <span className="block text-xs text-muted">&ldquo;{p.reopenReason}&rdquo;</span> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function ClosingNotYet({ matterId }: { matterId: string }) {
  return (
    <Frame back={{ href: `/matters/${matterId}`, label: "Back to the matter" }} title="Close this matter">
      <Callout tone="info">Spector is being updated. Try again in a few minutes.</Callout>
    </Frame>
  );
}

export function ClosingSkeleton() {
  return (
    <div aria-busy="true" className="mx-auto flex w-full max-w-[760px] flex-col gap-4 px-4 pt-4 md:px-8">
      <span role="status" className="sr-only">
        Loading
      </span>
      <Skeleton className="h-4 w-48" />
      <Skeleton className="h-7 w-56" />
      <Skeleton className="h-4 w-full max-w-lg" />
      <Skeleton className="h-64" />
    </div>
  );
}
