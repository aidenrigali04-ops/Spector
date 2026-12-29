"use client";

import { DropdownMenu } from "radix-ui";
import { clsx } from "clsx";
import { MoreHorizontal } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import {
  cancelWaitingItem,
  createPromise,
  createUpdate,
  createWaitingItem,
  moveUpdate,
  receivePart,
  resolvePromise,
  reviewPart,
} from "@/app/(paper)/(app)/clients/follow-through-actions";
import type {
  ClientPromise,
  ClientUpdate,
  MatterFollowThrough,
  MatterStatus,
  UpdateChannel,
  UpdateStatus,
  WaitingItem,
  WaitingPart,
} from "@/server/crm/follow-through";
import { AskClient } from "../portal/ask-client";
import { AskedActions, AskedDetails, askedStanding } from "../portal/asked-part";
import { PortalAudience } from "../portal/portal-audience";
import { Badge, Button, DialogClose, Field, floating, IconButton, Input, menuItem, Select, Sheet, Textarea, type BadgeTone } from "../ui";
import { DateCell, TimeCell } from "./cells";
import { ReasonDialog } from "./reason-dialog";
import { AddButton, Quiet, SubHeading } from "./record-frame";
import { useRun } from "./use-run";

/*
 * M1 Slice 8: status and follow-through on a matter. The status pane answers "where are we on this?" in
 * five rows, each a link to its rows. Below it: what the firm is waiting for, what it promised the client,
 * and what it told them. Completing a task, getting the result and telling the client stay separate.
 * Entry is by hand; nothing here is drafted by the model.
 */

export interface FollowThroughContext {
  matter: { id: string; name: string; clientId: string };
  members: { id: string; name: string }[];
  /** The client's people: who a promise can be made to. */
  people: { id: string; name: string }[];
  viewerId: string;
  /** Owners, admins and attorneys accept parts and approve held updates. */
  canReview: boolean;
  timeZone: string;
  now: string;
}

/** Today in the firm's time zone, as yyyy-mm-dd. */
export function todayIn(timeZone: string, now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** A date-only value (yyyy-mm-dd) as "Dec 20", with the year when it isn't this year's. */
export function dayLabel(day: string, today: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const date = new Date(Date.UTC(y!, m! - 1, d!));
  const sameYear = day.slice(0, 4) === today.slice(0, 4);
  return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) }).format(date);
}

const nameOf = (members: { id: string; name: string }[], id: string | null) => (id ? (members.find((m) => m.id === id)?.name ?? "A former member") : null);

const CHANGE_WORD: Record<string, string> = {
  note: "Note",
  call: "Call",
  meeting: "Meeting",
  task: "Task done",
  stage: "Stage",
  update: "Update delivered",
  part: "Received",
};

const linkClass = "rounded-sm font-medium text-cta-ink underline-offset-2 hover:underline";

/* ───────────────────────────── the status pane ───────────────────────────── */

const CONTACT_WORD = { call: "connected call", update: "delivered update", release: "release confirmed arrived" } as const;

export function StatusPane({ status, context, onActivities }: { status: MatterStatus; context: FollowThroughContext; onActivities: () => void }) {
  const headingId = useId();
  const { matter, members, timeZone } = context;
  const now = new Date(context.now);
  const waitingHref = `/clients/waiting?tab=open&matter=${matter.id}`;
  const reviewHref = `/clients/waiting?tab=attention&review=1&matter=${matter.id}`;
  const review = status.reviewParts + status.reviewUpdates;

  return (
    <section aria-labelledby={headingId} className="rounded-md border border-line">
      <h2 id={headingId} className="border-b border-line px-4 py-2.5 text-sm font-semibold text-ink">
        Status
      </h2>
      <dl className="divide-y divide-line text-sm">
        <Row label="Last meaningful change">
          {status.lastChange ? (
            <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
              <ChangeLink change={status.lastChange} onActivities={onActivities} />
              <span className="text-muted">
                <TimeCell at={status.lastChange.at} now={now} timeZone={timeZone} empty="" />
                {status.lastChange.by ? ` · ${nameOf(members, status.lastChange.by)}` : null}
              </span>
            </span>
          ) : (
            <span className="text-muted">Nothing yet</span>
          )}
        </Row>
        <Row label="Waiting on">
          <Link href={waitingHref} className={linkClass}>
            {status.waitingOpen === 1 ? "1 item" : `${status.waitingOpen} items`}
          </Link>
          {status.waitingPartly ? <span className="text-muted">, {status.waitingPartly} partly satisfied</span> : null}
        </Row>
        <Row label="Needs attorney review">
          {review === 0 ? (
            <span className="text-muted">Nothing</span>
          ) : (
            <span className="flex flex-wrap gap-x-1.5">
              {status.reviewParts ? (
                <Link href={reviewHref} className={clsx(linkClass, "text-warn")}>
                  {status.reviewParts === 1 ? "1 part received" : `${status.reviewParts} parts received`}
                </Link>
              ) : null}
              {status.reviewParts && status.reviewUpdates ? <span className="text-muted">·</span> : null}
              {status.reviewUpdates ? (
                <a href="#client-updates" className={clsx(linkClass, "text-warn")}>
                  {status.reviewUpdates === 1 ? "1 update held" : `${status.reviewUpdates} updates held`}
                </a>
              ) : null}
            </span>
          )}
        </Row>
        <Row label="Next action">
          {status.nextTask ? (
            <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
              <a href="#upcoming" className={clsx(linkClass, "truncate")}>
                {status.nextTask.title}
              </a>
              <span className="text-muted">
                {status.nextTask.dueAt ? (
                  <>
                    due <DateCell at={status.nextTask.dueAt} timeZone={timeZone} />
                  </>
                ) : (
                  "no due date"
                )}
                {` · ${nameOf(members, status.nextTask.assigneeId)}`}
              </span>
            </span>
          ) : (
            <span className="text-muted">None planned</span>
          )}
        </Row>
        <Row label="Last verified client contact">
          {status.lastContact ? (
            <span className="flex flex-wrap items-baseline gap-x-1.5">
              {status.lastContact.kind === "update" ? (
                <a href={`#update-${status.lastContact.ref}`} className={linkClass}>
                  <DateCell at={status.lastContact.at} timeZone={timeZone} />
                </a>
              ) : status.lastContact.kind === "release" ? (
                <Link href={`/matters/${context.matter.id}/outbox`} className={linkClass}>
                  <DateCell at={status.lastContact.at} timeZone={timeZone} />
                </Link>
              ) : (
                <button type="button" onClick={onActivities} className={linkClass}>
                  <DateCell at={status.lastContact.at} timeZone={timeZone} />
                </button>
              )}
              <span className="text-muted">{CONTACT_WORD[status.lastContact.kind]}</span>
            </span>
          ) : (
            <span className="font-medium text-ink">Unknown</span>
          )}
        </Row>
      </dl>
      <p className="border-t border-line px-4 py-2 text-xs text-muted">Contact counts logged calls that connected, and updates and releases confirmed delivered. Email isn&apos;t connected.</p>
    </section>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-0.5 px-4 py-2 @md:grid-cols-[200px_1fr] @md:gap-4">
      <dt className="text-muted">{label}</dt>
      <dd className="min-w-0 text-ink">{children}</dd>
    </div>
  );
}

function ChangeLink({ change, onActivities }: { change: NonNullable<MatterStatus["lastChange"]>; onActivities: () => void }) {
  const text = `${CHANGE_WORD[change.kind] ?? "Change"}: ${change.label || "untitled"}`;
  if (change.kind === "update") return <a href={`#update-${change.ref}`} className={clsx(linkClass, "truncate")}>{text}</a>;
  if (change.kind === "part") return <a href={`#waiting-${change.ref}`} className={clsx(linkClass, "truncate")}>{text}</a>;
  return (
    <button type="button" onClick={onActivities} className={clsx(linkClass, "truncate text-left")}>
      {text}
    </button>
  );
}

/* ───────────────────────────── the matter's sections ───────────────────────────── */

/** The status pane and the three follow-through sections, at the top of a matter's Overview. */
export function MatterFollowThroughView({
  data,
  context,
  readOnly,
  onActivities,
}: {
  data: MatterFollowThrough;
  context: FollowThroughContext;
  readOnly: boolean;
  onActivities: () => void;
}) {
  const [adding, setAdding] = useState<"waiting" | "ask" | "promise" | "update" | null>(null);
  const add = readOnly ? undefined : (what: "waiting" | "promise" | "update") => () => setAdding(what);
  return (
    <div className="flex flex-col gap-8">
      <StatusPane status={data.status} context={context} onActivities={onActivities} />

      <section aria-labelledby="waiting-on">
        <SubHeading
          id="waiting-on"
          action={
            add ? (
              <div className="flex shrink-0 items-center gap-1">
                <Button variant="ghost" size="xs" onClick={() => setAdding("ask")}>
                  Ask the client
                </Button>
                <AddButton label="Add a waiting item" onClick={add("waiting")} />
              </div>
            ) : undefined
          }
        >
          Waiting on
        </SubHeading>
        {data.waiting.length ? (
          <ul className="flex flex-col gap-3">
            {data.waiting.map((item) => (
              <li key={item.id} id={`waiting-${item.id}`}>
                <WaitingCard item={item} context={context} readOnly={readOnly} showMatter={false} />
              </li>
            ))}
          </ul>
        ) : (
          <Quiet>{readOnly ? "Nothing open." : "Nothing open. Add what the firm is waiting for, from whom, and when to check."}</Quiet>
        )}
      </section>

      <section aria-labelledby="promises">
        <SubHeading id="promises" action={add ? <AddButton label="Add a promise" onClick={add("promise")} /> : undefined}>
          Promised to the client
        </SubHeading>
        {data.promises.length ? (
          <ul className="flex flex-col divide-y divide-line rounded-md border border-line">
            {data.promises.map((p) => (
              <li key={p.id}>
                <PromiseRow promise={p} context={context} updates={data.updates} readOnly={readOnly} showClient={false} />
              </li>
            ))}
          </ul>
        ) : (
          <Quiet>No open promises.</Quiet>
        )}
      </section>

      <section aria-labelledby="client-updates-heading" id="client-updates">
        <SubHeading id="client-updates-heading" action={add ? <AddButton label="Add a client update" onClick={add("update")} /> : undefined}>
          Client updates
        </SubHeading>
        {data.updates.length ? (
          <ul className="flex flex-col divide-y divide-line rounded-md border border-line">
            {data.updates.map((u) => (
              <li key={u.id} id={`update-${u.id}`}>
                <UpdateRow update={u} context={context} readOnly={readOnly} />
              </li>
            ))}
          </ul>
        ) : (
          <Quiet>No updates yet. A draft or a failed send never counts as contact.</Quiet>
        )}
      </section>

      <WaitingSheet open={adding === "waiting"} onOpenChange={(o) => setAdding(o ? "waiting" : null)} context={context} />
      {adding === "ask" ? (
        <AskClient
          about={{ matterId: context.matter.id, clientId: context.matter.clientId, part: null }}
          today={todayIn(context.timeZone, new Date(context.now))}
          timeZone={context.timeZone}
          onClose={() => setAdding(null)}
        />
      ) : null}
      <PromiseSheet open={adding === "promise"} onOpenChange={(o) => setAdding(o ? "promise" : null)} context={context} />
      <UpdateSheet open={adding === "update"} onOpenChange={(o) => setAdding(o ? "update" : null)} context={context} />
    </div>
  );
}

/* ───────────────────────────── waiting items ───────────────────────────── */

const STATE: Record<WaitingItem["state"], [string, BadgeTone]> = {
  open: ["Open", "neutral"],
  partly: ["Partly satisfied", "blue"],
  satisfied: ["Satisfied", "ok"],
  cancelled: ["Cancelled", "outline"],
};

export function WaitingCard({
  item,
  context,
  readOnly,
  showMatter,
}: {
  item: WaitingItem;
  context: Pick<FollowThroughContext, "members" | "canReview" | "timeZone" | "now">;
  readOnly: boolean;
  showMatter: boolean;
}) {
  const today = todayIn(context.timeZone, new Date(context.now));
  const late = item.reviewOn < today && (item.state === "open" || item.state === "partly");
  const [label, tone] = STATE[item.state];
  const { run } = useRun();
  const closed = item.state === "satisfied" || item.state === "cancelled";
  return (
    <article aria-label={`${item.expectedResult} from ${item.counterparty}`} className="rounded-md border border-line px-4 py-3">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-ink">
            {item.expectedResult} <span className="font-normal text-muted">from {item.counterparty}</span>
          </p>
          <p className="mt-0.5 text-xs text-muted">
            {showMatter ? (
              <>
                <Link href={`/matters/${item.matter.id}`} className={linkClass}>
                  {item.matter.number ? `${item.matter.number} ` : ""}
                  {item.matter.name}
                </Link>
                {" · "}
              </>
            ) : null}
            {nameOf(context.members, item.ownerId)}
            {item.backupId ? `, backed up by ${nameOf(context.members, item.backupId)}` : ""}
            {" · "}
            <span className={clsx(late && "font-medium text-danger")}>
              {late ? "Review was due " : "Review "}
              {dayLabel(item.reviewOn, today)}
            </span>
          </p>
          {item.proofRequired ? <p className="mt-0.5 text-xs text-muted">Proof required: {item.proofRequired}</p> : null}
        </div>
        <Badge tone={tone}>{label}</Badge>
        {!readOnly && !closed ? (
          <DropdownMenu.Root>
            <DropdownMenu.Trigger asChild>
              <IconButton label={`More for ${item.expectedResult}`} size="sm">
                <MoreHorizontal aria-hidden />
              </IconButton>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content align="end" sideOffset={4} className={clsx(floating, "min-w-40")}>
                <DropdownMenu.Item className={menuItem} onSelect={() => void run(() => cancelWaitingItem(item.id), "Waiting item cancelled")}>
                  Cancel item
                </DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        ) : null}
      </div>
      <ul className="mt-2 flex flex-col gap-1.5" aria-label="Parts">
        {item.parts.map((part) => (
          <li key={part.id}>
            <PartRow part={part} item={item} context={context} readOnly={readOnly || closed} />
          </li>
        ))}
      </ul>
    </article>
  );
}

/** How a part stands, with what the client said when they were asked for it. */
function standing(part: WaitingPart, now: string): [string, BadgeTone] {
  if (part.review === "accepted") return ["Accepted", "ok"];
  if (part.receivedAt !== null && part.review === "pending") return ["Needs review", "warn"];
  const asked = part.asked && part.asked.state !== "accepted" && part.asked.state !== "closed" ? askedStanding(part.asked, now) : null;
  if (part.review === "returned" && asked?.[1] !== "warn") return ["Sent back", "danger"];
  return asked ?? ["Outstanding", "neutral"];
}

function PartRow({
  part,
  item,
  context,
  readOnly,
}: {
  part: WaitingPart;
  item: Pick<WaitingItem, "matter" | "client">;
  context: Pick<FollowThroughContext, "members" | "canReview" | "timeZone" | "now">;
  readOnly: boolean;
}) {
  const { canReview, timeZone, now, members } = context;
  const { run } = useRun();
  const router = useRouter();
  const [asking, setAsking] = useState<"receive" | "return" | "client" | null>(null);
  const toReview = part.receivedAt !== null && part.review === "pending";
  // What the client was asked for it, and whether that's still going. Over, it's there for what they said.
  const asked = part.asked?.state === "closed" && !part.asked.notes.length ? null : part.asked;
  const open = asked?.state === "accepted" || asked?.state === "closed" ? null : asked;
  const files = open?.state === "sent" && open.files.length > 0;
  /** On what's here. Refused when they've sent more since: the page is read again, to have it. */
  const review = async (decision: "accepted" | "returned", note: string, done: string) => {
    const ok = await run(() => reviewPart(part.id, decision, note, open?.notes.at(-1)?.id ?? null), done);
    if (!ok) router.refresh();
    return ok;
  };
  const today = todayIn(timeZone, new Date(now));
  const [word, tone] = standing(part, now);
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="min-w-0 flex-1">
          <span className="text-ink">{part.label}</span>
          {part.receivedNote && part.receivedAt ? <span className="text-muted"> · {part.receivedNote}</span> : null}
          {part.review === "returned" && part.reviewNote && !open ? <span className="text-muted"> · {part.reviewNote}</span> : null}
        </span>
        <Badge tone={tone}>{word}</Badge>
        {!readOnly && part.receivedAt === null && !open ? (
          <>
            <Button size="xs" variant="secondary" onClick={() => setAsking("receive")} aria-label={`Received: ${part.label}`}>
              Received
            </Button>
            <Button size="xs" variant="ghost" onClick={() => setAsking("client")} aria-label={`Ask client for ${part.label}`}>
              Ask client
            </Button>
          </>
        ) : null}
        {!readOnly && toReview && canReview ? (
          <>
            <Button
              size="xs"
              variant="secondary"
              onClick={() => void review("accepted", "", files ? "Accepted, and filed in Records" : "Part accepted")}
              aria-label={`${files ? "Accept and file" : "Accept"} ${part.label}`}
            >
              {files ? "Accept and file" : "Accept"}
            </Button>
            <Button size="xs" variant="ghost" onClick={() => setAsking("return")} aria-label={`Send back ${part.label}`}>
              Send back
            </Button>
          </>
        ) : null}
        {!readOnly && open && open.state !== "sent" ? (
          <AskedActions asked={open} label={part.label} clientId={item.client.id} today={today} timeZone={timeZone} now={now} run={run} onReceived={() => setAsking("receive")} />
        ) : null}
      </div>
      {asked ? (
        <AskedDetails asked={asked} label={part.label} matterId={item.matter.id} nameOf={(id) => nameOf(members, id)} canReview={canReview} timeZone={timeZone} now={now} />
      ) : null}
      <ReasonDialog
        open={asking === "receive"}
        onOpenChange={(o) => setAsking(o ? "receive" : null)}
        title={`Received: ${part.label}`}
        label="What came back"
        hint={open ? `${open.person} isn't asked for it any more once this is logged.` : undefined}
        optional
        submit="Log it"
        onSubmit={(note) => run(() => receivePart(part.id, note), "Logged as received")}
      />
      <ReasonDialog
        open={asking === "return"}
        onOpenChange={(o) => setAsking(o ? "return" : null)}
        title={`Send back ${part.label}`}
        label="Why it's sent back"
        hint={
          !open ? undefined : open.off ? `${open.person} doesn't have the portal any more, so this doesn't reach them. You can ask someone else for it after.` : `${open.person} reads this in the portal.`
        }
        submit="Send back"
        onSubmit={(note) => review("returned", note, "Part sent back")}
      />
      {asking === "client" ? (
        <AskClient
          about={{ matterId: item.matter.id, clientId: item.client.id, part: { id: part.id, label: part.label } }}
          today={today}
          timeZone={timeZone}
          onClose={() => setAsking(null)}
        />
      ) : null}
    </div>
  );
}

function WaitingSheet({ open, onOpenChange, context }: { open: boolean; onOpenChange: (o: boolean) => void; context: FollowThroughContext }) {
  const formId = useId();
  const { run, busy } = useRun();
  const blank = () => ({
    expectedResult: "",
    counterparty: "",
    proofRequired: "",
    ownerId: context.viewerId,
    backupId: "none",
    reviewOn: todayIn(context.timeZone, new Date(context.now)),
    parts: "",
  });
  const [v, setV] = useState(blank);
  const set = (k: keyof ReturnType<typeof blank>, value: string) => setV((x) => ({ ...x, [k]: value }));
  const memberOptions = context.members.map((m) => ({ value: m.id, label: m.name }));
  return (
    <Sheet
      open={open}
      onOpenChange={(o) => {
        if (!o) setV(blank());
        onOpenChange(o);
      }}
      title="Add a waiting item"
      description={context.matter.name}
      footer={
        <>
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button variant="primary" type="submit" form={formId} loading={busy}>
            Add waiting item
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="flex flex-col gap-5"
        onSubmit={async (e) => {
          e.preventDefault();
          const parts = v.parts
            .split("\n")
            .map((s) => s.trim())
            .filter(Boolean);
          const ok = await run(
            () =>
              createWaitingItem({
                matterId: context.matter.id,
                expectedResult: v.expectedResult,
                counterparty: v.counterparty,
                proofRequired: v.proofRequired || undefined,
                ownerId: v.ownerId,
                backupId: v.backupId === "none" ? null : v.backupId,
                reviewOn: v.reviewOn,
                parts,
              }),
            "Waiting item added",
          );
          if (ok) {
            setV(blank());
            onOpenChange(false);
          }
        }}
      >
        <Field label="Expected result">{(ids) => <Input id={ids.id} value={v.expectedResult} onChange={(e) => set("expectedResult", e.currentTarget.value)} autoFocus required />}</Field>
        <Field label="From" hint="Who owes it: a court, an agency, a provider, opposing counsel, the client.">
          {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} value={v.counterparty} onChange={(e) => set("counterparty", e.currentTarget.value)} required />}
        </Field>
        <Field label="Proof required" optional hint="What closes it. A reply or an unrelated file doesn't.">
          {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} value={v.proofRequired} onChange={(e) => set("proofRequired", e.currentTarget.value)} />}
        </Field>
        <Field label="Parts" optional hint="One per line, when it comes in pieces. Left empty, the expected result is its one part.">
          {(ids) => <Textarea id={ids.id} aria-describedby={ids.describedBy} value={v.parts} onChange={(e) => set("parts", e.currentTarget.value)} rows={3} />}
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Owner">{(ids) => <Select id={ids.id} value={v.ownerId} onValueChange={(x) => set("ownerId", x)} options={memberOptions} />}</Field>
          <Field label="Backup">
            {(ids) => (
              <Select
                id={ids.id}
                value={v.backupId}
                onValueChange={(x) => set("backupId", x)}
                options={[{ value: "none", label: "No backup" }, ...memberOptions.filter((m) => m.value !== v.ownerId)]}
              />
            )}
          </Field>
        </div>
        <Field label="Review on">{(ids) => <Input id={ids.id} type="date" value={v.reviewOn} onChange={(e) => set("reviewOn", e.currentTarget.value)} required />}</Field>
      </form>
    </Sheet>
  );
}

/* ───────────────────────────── promises ───────────────────────────── */

export function PromiseRow({
  promise,
  context,
  updates,
  readOnly,
  showClient,
}: {
  promise: ClientPromise;
  context: Pick<FollowThroughContext, "members" | "timeZone" | "now">;
  /** Delivered updates that could have kept it. */
  updates: ClientUpdate[];
  readOnly: boolean;
  showClient: boolean;
}) {
  const today = todayIn(context.timeZone, new Date(context.now));
  const due = promise.dueOn <= today;
  const { run } = useRun();
  const delivered = updates.filter((u) => u.status === "delivered" && u.clientId === promise.client.id);
  return (
    <div className="flex items-start gap-2 px-4 py-2.5">
      <div className="min-w-0 flex-1">
        <p className="text-sm text-ink">{promise.words}</p>
        <p className="mt-0.5 text-xs text-muted">
          {showClient ? (
            <>
              <Link href={promise.matter ? `/matters/${promise.matter.id}` : `/clients/${promise.client.id}`} className={linkClass}>
                {promise.client.name}
                {promise.matter ? ` · ${promise.matter.name}` : ""}
              </Link>
              {" · "}
            </>
          ) : null}
          {promise.audience ? `To ${promise.audience.name} · ` : ""}
          {nameOf(context.members, promise.ownerId)}
          {promise.source ? ` · ${promise.source}` : ""}
          {" · "}
          <span className={clsx(due && "font-medium text-warn")}>
            {promise.dueOn < today ? "Was due " : "Due "}
            {dayLabel(promise.dueOn, today)}
          </span>
        </p>
      </div>
      {!readOnly ? (
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <IconButton label={`More for the promise: ${promise.words}`} size="sm">
              <MoreHorizontal aria-hidden />
            </IconButton>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content align="end" sideOffset={4} className={clsx(floating, "min-w-48")}>
              <DropdownMenu.Item className={menuItem} onSelect={() => void run(() => resolvePromise(promise.id, "kept"), "Promise kept")}>
                Mark kept
              </DropdownMenu.Item>
              {delivered.slice(0, 3).map((u) => (
                <DropdownMenu.Item key={u.id} className={menuItem} onSelect={() => void run(() => resolvePromise(promise.id, "kept", u.id), "Promise kept")}>
                  Kept by: {u.body.slice(0, 40)}
                  {u.body.length > 40 ? "…" : ""}
                </DropdownMenu.Item>
              ))}
              <DropdownMenu.Item className={menuItem} onSelect={() => void run(() => resolvePromise(promise.id, "missed"), "Promise marked missed")}>
                Mark missed
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      ) : null}
    </div>
  );
}

function PromiseSheet({ open, onOpenChange, context }: { open: boolean; onOpenChange: (o: boolean) => void; context: FollowThroughContext }) {
  const formId = useId();
  const { run, busy } = useRun();
  const blank = () => ({ words: "", audienceId: "none", dueOn: todayIn(context.timeZone, new Date(context.now)), ownerId: context.viewerId, source: "", scope: "matter" });
  const [v, setV] = useState(blank);
  const set = (k: keyof ReturnType<typeof blank>, value: string) => setV((x) => ({ ...x, [k]: value }));
  return (
    <Sheet
      open={open}
      onOpenChange={(o) => {
        if (!o) setV(blank());
        onOpenChange(o);
      }}
      title="Add a promise"
      description="What the firm told the client it would do, and by when. Kept apart from tasks."
      footer={
        <>
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button variant="primary" type="submit" form={formId} loading={busy}>
            Add promise
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="flex flex-col gap-5"
        onSubmit={async (e) => {
          e.preventDefault();
          const ok = await run(
            () =>
              createPromise({
                clientId: context.matter.clientId,
                matterId: v.scope === "matter" ? context.matter.id : null,
                words: v.words,
                audienceId: v.audienceId === "none" ? null : v.audienceId,
                dueOn: v.dueOn,
                ownerId: v.ownerId,
                source: v.source || undefined,
              }),
            "Promise added",
          );
          if (ok) {
            setV(blank());
            onOpenChange(false);
          }
        }}
      >
        <Field label="What was promised">
          {(ids) => <Input id={ids.id} value={v.words} onChange={(e) => set("words", e.currentTarget.value)} placeholder="An update on the records by Friday" autoFocus required />}
        </Field>
        <Field label="About">
          {(ids) => (
            <Select
              id={ids.id}
              value={v.scope}
              onValueChange={(x) => set("scope", x)}
              options={[
                { value: "matter", label: context.matter.name },
                { value: "client", label: "The whole client" },
              ]}
            />
          )}
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="To">
            {(ids) => <Select id={ids.id} value={v.audienceId} onValueChange={(x) => set("audienceId", x)} options={[{ value: "none", label: "The client" }, ...context.people.map((p) => ({ value: p.id, label: p.name }))]} />}
          </Field>
          <Field label="Due">{(ids) => <Input id={ids.id} type="date" value={v.dueOn} onChange={(e) => set("dueOn", e.currentTarget.value)} required />}</Field>
        </div>
        <Field label="Owner">{(ids) => <Select id={ids.id} value={v.ownerId} onValueChange={(x) => set("ownerId", x)} options={context.members.map((m) => ({ value: m.id, label: m.name }))} />}</Field>
        <Field label="Where it was promised" optional>
          {(ids) => <Input id={ids.id} value={v.source} onChange={(e) => set("source", e.currentTarget.value)} placeholder="Call on Monday" />}
        </Field>
      </form>
    </Sheet>
  );
}

/* ───────────────────────────── client updates ───────────────────────────── */

const UPDATE_STATUS: Record<UpdateStatus, [string, BadgeTone]> = {
  draft: ["Draft", "neutral"],
  held: ["Held for review", "warn"],
  sent: ["Sent", "blue"],
  delivered: ["Delivered", "ok"],
  failed: ["Failed", "danger"],
};

const CHANNELS: { value: UpdateChannel; label: string }[] = [
  { value: "email", label: "Email" },
  { value: "letter", label: "Letter" },
  { value: "portal", label: "Portal" },
  { value: "text", label: "Text message" },
  { value: "other", label: "Other" },
];

type UpdateMove = { to: UpdateStatus; label: string; done: string };

/**
 * The moves an update can make from where it is, as its menu offers them. Sent through the portal, it's on the client's
 * screen. Once held for review, only a reviewer sends it, also when it went back to draft.
 */
export function updateMoves(status: UpdateStatus, canReview: boolean, channel: UpdateChannel = "email", wasHeld = false): UpdateMove[] {
  const portal = channel === "portal";
  const approve: UpdateMove = portal
    ? { to: "sent", label: "Approve and show in the portal", done: "Approved, and added to the client's portal" }
    : { to: "sent", label: "Approve and mark sent", done: "Approved and marked sent" };
  const send: UpdateMove = portal ? { to: "sent", label: "Show it in the portal", done: "Added to the client's portal" } : { to: "sent", label: "Mark sent", done: "Marked sent" };
  switch (status) {
    case "draft":
      return [{ to: "held", label: "Hold for attorney review", done: "Held for review" }, ...(!wasHeld ? [send] : canReview ? [approve] : [])];
    case "held":
      return [...(canReview ? [approve] : []), { to: "draft", label: "Back to draft", done: "Back to draft" }];
    case "sent":
      return [
        { to: "delivered", label: "Confirm delivered", done: "Delivery confirmed" },
        { to: "failed", label: "Mark failed", done: "Marked failed" },
      ];
    case "failed":
      return [{ to: "sent", label: "Send again", done: "Marked sent again" }];
    default:
      return [];
  }
}

function UpdateRow({ update, context, readOnly }: { update: ClientUpdate; context: FollowThroughContext; readOnly: boolean }) {
  const [word, tone] = UPDATE_STATUS[update.status];
  const { run } = useRun();
  const [failing, setFailing] = useState(false);
  const moves = readOnly ? [] : updateMoves(update.status, context.canReview, update.channel, update.wasHeld);
  const channel = CHANNELS.find((c) => c.value === update.channel)?.label ?? "Other";
  const when = update.deliveredAt ?? update.sentAt ?? update.createdAt;
  return (
    <div className="flex items-start gap-2 px-4 py-2.5">
      <div className="min-w-0 flex-1">
        <p className="line-clamp-2 text-sm text-ink">{update.body}</p>
        <p className="mt-0.5 text-xs text-muted">
          {channel} · <DateCell at={when} timeZone={context.timeZone} />
          {update.status === "failed" && update.failedReason ? ` · ${update.failedReason}` : ""}
          {update.status === "draft" && update.wasHeld ? " · an attorney approves it before it goes" : ""}
          {update.matterId === null ? " · the whole client" : ""}
        </p>
      </div>
      <Badge tone={tone}>{word}</Badge>
      {moves.length ? (
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <IconButton label={`Move the update: ${update.body.slice(0, 40)}`} size="sm">
              <MoreHorizontal aria-hidden />
            </IconButton>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content align="end" sideOffset={4} className={clsx(floating, "min-w-48")}>
              {moves.map((m) => (
                <DropdownMenu.Item
                  key={m.to}
                  className={menuItem}
                  onSelect={() => (m.to === "failed" ? setFailing(true) : void run(() => moveUpdate(update.id, m.to), m.done))}
                >
                  {m.label}
                </DropdownMenu.Item>
              ))}
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      ) : null}
      <ReasonDialog
        open={failing}
        onOpenChange={setFailing}
        title="Mark the update failed"
        label="Why it failed"
        submit="Mark failed"
        onSubmit={(reason) => run(() => moveUpdate(update.id, "failed", { reason }), "Marked failed")}
      />
    </div>
  );
}

function UpdateSheet({ open, onOpenChange, context }: { open: boolean; onOpenChange: (o: boolean) => void; context: FollowThroughContext }) {
  const formId = useId();
  const { run, busy } = useRun();
  const blank = () => ({ channel: "email" as UpdateChannel, body: "", status: "draft" as "draft" | "held" | "sent", scope: "matter" });
  const [v, setV] = useState(blank);
  return (
    <Sheet
      open={open}
      onOpenChange={(o) => {
        if (!o) setV(blank());
        onOpenChange(o);
      }}
      title="Add a client update"
      description="What the client was told, or will be. Only a confirmed delivery counts as contact."
      footer={
        <>
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button variant="primary" type="submit" form={formId} loading={busy}>
            Add update
          </Button>
        </>
      }
    >
      <form
        id={formId}
        className="flex flex-col gap-5"
        onSubmit={async (e) => {
          e.preventDefault();
          const ok = await run(
            () => createUpdate({ clientId: context.matter.clientId, matterId: v.scope === "matter" ? context.matter.id : null, channel: v.channel, body: v.body, status: v.status }),
            "Update added",
          );
          if (ok) {
            setV(blank());
            onOpenChange(false);
          }
        }}
      >
        <Field label="What the client is told">
          {(ids) => <Textarea id={ids.id} value={v.body} onChange={(e) => {
                // Read the value now: React clears currentTarget before the updater runs.
                const body = e.currentTarget.value;
                setV((x) => ({ ...x, body }));
              }} rows={5} autoFocus required />}
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Channel">
            {(ids) => <Select id={ids.id} value={v.channel} onValueChange={(x) => setV((y) => ({ ...y, channel: x as UpdateChannel }))} options={CHANNELS} />}
          </Field>
          <Field label="About">
            {(ids) => (
              <Select
                id={ids.id}
                value={v.scope}
                onValueChange={(x) => setV((y) => ({ ...y, scope: x }))}
                options={[
                  { value: "matter", label: context.matter.name },
                  { value: "client", label: "The whole client" },
                ]}
              />
            )}
          </Field>
        </div>
        {v.channel === "portal" ? (
          <p role="status" className="-mt-2 text-xs text-muted">
            <PortalAudience clientId={context.matter.clientId} matterId={v.scope === "matter" ? context.matter.id : null} />
          </p>
        ) : null}
        <Field label="Status" hint="Settlement offers, advice and strategy go to an attorney: hold the update for review.">
          {(ids) => (
            <Select
              id={ids.id}
              aria-describedby={ids.describedBy}
              value={v.status}
              onValueChange={(x) => setV((y) => ({ ...y, status: x as "draft" | "held" | "sent" }))}
              options={[
                { value: "draft", label: "Draft" },
                { value: "held", label: "Hold for attorney review" },
                { value: "sent", label: v.channel === "portal" ? "Show it in the portal now" : "Already sent" },
              ]}
            />
          )}
        </Field>
      </form>
    </Sheet>
  );
}
