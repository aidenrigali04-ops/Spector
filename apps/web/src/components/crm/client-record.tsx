"use client";

import { clsx } from "clsx";
import { ChevronDown, Mail, MessageSquarePlus, Phone, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import type { ClientDetail, ClientRecord, MatterSummary, PersonSummary, TimelineItem, TimelineKind } from "@/server/crm/client-record";
import { ProductLogo } from "../brand/logos";
import { useShell } from "../shell/shell-context";
import { TopBarCrumbs } from "../shell/top-bar-crumbs";
import { Avatar, Badge, Button, buttonClass, EmptyState, Monogram, Segmented, Skeleton, TBody, TD, TH, THead, Table, TabPanel, Tabs, Tip } from "../ui";
import { DateCell, EmptyCell, StatusCell, TimeCell } from "./cells";
import { useClientListHref } from "./list-memory";
import { Consent, ContactLines, dateOnly, isPinned, KIND_LABEL, MATTER_STATUS, PersonValue, Prop, ROLE_LABEL, STATUS_WORD, UpcomingTask } from "./record-parts";
import { Timeline, TimelineCard, TIMELINE_FILTERS } from "./timeline";

/*
 * A client's record, modeled on HubSpot's: who the client is and their properties on the left,
 * what is due and what has happened in the middle, their matters and people on the right. From
 * 1024px the left column and the middle scroll on their own; from 1440px the connected records get
 * their own column, and below that they sit under About.
 */

type RecordTab = "overview" | "activities" | "matters";

export function ClientRecordView({ record, now, timeZone }: { record: ClientRecord; now: string; timeZone: string }) {
  const [tab, setTab] = useState<RecordTab>("overview");
  const { client, matters, people } = record;
  const connected = <Connected matters={matters} people={people} onAllMatters={() => setTab("matters")} />;

  return (
    <div className="scroll-quiet flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
      <div className="scroll-quiet shrink-0 border-line lg:w-[300px] lg:overflow-y-auto lg:border-r">
        <Identity client={client} />
        <Section title="About this client">
          <About client={client} timeZone={timeZone} />
        </Section>
        <div className="min-[1440px]:hidden">{connected}</div>
      </div>

      <div className="scroll-quiet @container min-w-0 flex-1 px-4 pt-2 pb-10 md:px-6 lg:overflow-y-auto">
        <Tabs
          value={tab}
          onValueChange={setTab}
          aria-label="Client record"
          tabs={[
            { value: "overview", label: "Overview" },
            { value: "activities", label: "Activities" },
            { value: "matters", label: "Matters", count: matters.length },
          ]}
        >
          <TabPanel value="overview" className="pt-5">
            <Overview record={record} now={now} timeZone={timeZone} onAllActivity={() => setTab("activities")} />
          </TabPanel>
          <TabPanel value="activities" className="pt-5">
            <Activities timeline={record.timeline} timeZone={timeZone} />
          </TabPanel>
          <TabPanel value="matters" className="pt-5">
            <MattersTable matters={matters} />
          </TabPanel>
        </Tabs>
      </div>

      <div className="scroll-quiet hidden w-[300px] shrink-0 overflow-y-auto border-l border-line min-[1440px]:block">{connected}</div>
    </div>
  );
}

/* ───────────────────────────── left: who the client is ───────────────────────────── */

function Identity({ client }: { client: ClientDetail }) {
  const listHref = useClientListHref();
  const { startChat } = useShell();
  const tel = client.phone?.replace(/[^\d+]/g, "");

  return (
    <header className="border-b border-line px-4 pt-4 pb-4">
      {/* In the top bar, as a chat shows its client: back to the list as it was left. */}
      <TopBarCrumbs>
        <li className="shrink-0">
          <Link href={listHref} className="flex h-7 items-center gap-1.5 rounded-sm px-1.5 text-ink-2 transition-colors hover:bg-surface hover:text-ink">
            <ProductLogo product="clients" size={16} />
            Clients
          </Link>
        </li>
        <li aria-hidden className="text-muted">
          /
        </li>
        <li aria-current="page" className="min-w-0 truncate font-medium text-ink">
          {client.name}
        </li>
      </TopBarCrumbs>

      <div className="flex items-start gap-3">
        {client.kind === "person" ? (
          <Avatar name={client.name} size="xl" className="size-12! text-base!" />
        ) : (
          <Monogram name={client.name} className="size-12 rounded-md text-lg" />
        )}
        <div className="min-w-0 flex-1 pt-0.5">
          <h1 className="text-xl leading-tight font-semibold break-words text-ink">{client.name}</h1>
          <p className="mt-1 text-sm text-muted">
            {KIND_LABEL[client.kind]} · {STATUS_WORD[client.status]}
          </p>
        </div>
      </div>

      <ContactLines client={client} className="mt-3" />

      {/* What can be done from here today. Note, Task, Log call and Meeting join them with Slice 2. */}
      <div className="mt-4 flex gap-1">
        <QuickAction Icon={Mail} label="Email" href={client.email ? `mailto:${client.email}` : undefined} unavailable="No email on file" />
        <QuickAction Icon={Phone} label="Call" href={tel ? `tel:${tel}` : undefined} unavailable="No phone number on file" />
        <QuickAction Icon={MessageSquarePlus} label="New chat" onClick={() => startChat("", [{ kind: "client", id: client.id, label: client.name }])} />
      </div>
    </header>
  );
}

function QuickAction({ Icon, label, href, onClick, unavailable }: { Icon: LucideIcon; label: string; href?: string; onClick?: () => void; unavailable?: string }) {
  const body = (
    <>
      <span className="flex size-9 items-center justify-center rounded-md border border-line bg-paper text-ink-2 shadow-xs transition-colors group-hover:border-line-strong group-hover:bg-surface group-hover:text-ink [&>svg]:size-4">
        <Icon aria-hidden />
      </span>
      <span className="text-xs text-ink-2">{label}</span>
    </>
  );
  const shape = "group flex w-16 flex-col items-center gap-1 rounded-md py-1";
  if (href) {
    return (
      <a href={href} className={shape}>
        {body}
      </a>
    );
  }
  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={shape}>
        {body}
      </button>
    );
  }
  // Present but not possible: it says why, rather than vanishing.
  return (
    <Tip label={unavailable} side="bottom">
      <button type="button" aria-disabled="true" className={clsx(shape, "cursor-not-allowed opacity-50")}>
        {body}
      </button>
    </Tip>
  );
}

/** A part of a record's side column, opened or folded from its heading, as in HubSpot. */
function Section({ title, count, children }: { title: string; count?: number; children: React.ReactNode }) {
  const id = useId();
  const [open, setOpen] = useState(true);
  return (
    <section aria-labelledby={`${id}-heading`} className="border-b border-line px-4 py-3">
      <h2 id={`${id}-heading`}>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={`${id}-body`}
          onClick={() => setOpen(!open)}
          className="-mx-1.5 flex w-[calc(100%+0.75rem)] items-center gap-1.5 rounded-sm px-1.5 py-1 text-left text-sm font-semibold text-ink transition-colors hover:bg-surface"
        >
          <ChevronDown aria-hidden className={clsx("size-4 shrink-0 text-icon transition-transform duration-[var(--dur-fast)]", !open && "-rotate-90")} />
          {title}
          {count !== undefined ? <span className="text-xs font-normal text-muted tabular-nums"> {count}</span> : null}
        </button>
      </h2>
      <div id={`${id}-body`} hidden={!open} className="pt-2">
        {children}
      </div>
    </section>
  );
}

function About({ client, timeZone }: { client: ClientDetail; timeZone: string }) {
  return (
    <dl className="flex flex-col gap-3">
      <Prop label="Status">
        <StatusCell status={client.status} />
      </Prop>
      <Prop label="Responsible attorney">
        <PersonValue name={client.responsibleName} empty="Unassigned" />
      </Prop>
      <Prop label="Originating attorney">
        <PersonValue name={client.originatingName} />
      </Prop>
      <Prop label="Practice area">{client.practiceArea ?? <EmptyCell />}</Prop>
      <Prop label="Client since">{client.clientSince ? dateOnly(client.clientSince) : <EmptyCell />}</Prop>
      <Prop label="Source">{client.source ?? <EmptyCell />}</Prop>
      {client.kind === "organization" ? <Prop label="Industry">{client.industry ?? <EmptyCell />}</Prop> : null}
      <Prop label="Address">{client.address ? <span className="whitespace-pre-line">{client.address}</span> : <EmptyCell />}</Prop>
      <Prop label="AI use">
        <Consent value={client.aiConsent} />
      </Prop>
      <Prop label="Created">
        <DateCell at={client.createdAt} timeZone={timeZone} />
      </Prop>
    </dl>
  );
}

/* ───────────────────────────── middle: what's due and what happened ───────────────────────────── */

function Highlight({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-md border border-line px-3 py-2.5">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="mt-1 text-sm font-medium text-ink">{children}</dd>
    </div>
  );
}

function SubHeading({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="mb-2 flex items-center justify-between gap-3">
      <h2 className="text-sm font-semibold text-ink">{children}</h2>
      {action}
    </div>
  );
}

function Overview({ record, now, timeZone, onAllActivity }: { record: ClientRecord; now: string; timeZone: string; onAllActivity: () => void }) {
  const at = new Date(now);
  const { client, upcoming, timeline } = record;
  const overdue = upcoming.filter((t) => t.dueAt && new Date(t.dueAt) < at).length;
  const pinned = timeline.filter(isPinned);
  const recent = timeline.filter((i) => !isPinned(i)).slice(0, 3);

  return (
    <div className="flex flex-col gap-8">
      <dl className="grid grid-cols-2 gap-2 @xl:grid-cols-4">
        <Highlight label="Status">
          <StatusCell status={client.status} />
        </Highlight>
        <Highlight label="Open matters">
          {client.openMatters}
          {client.intakeMatters ? <span className="font-normal text-muted">, {client.intakeMatters} in intake</span> : null}
        </Highlight>
        <Highlight label="Open tasks">
          {upcoming.length}
          {overdue ? <span className="text-warn">, {overdue} overdue</span> : null}
        </Highlight>
        <Highlight label="Last activity">
          <TimeCell at={client.lastActivityAt} now={at} timeZone={timeZone} empty="No activity" />
        </Highlight>
      </dl>

      <div>
        <SubHeading>Upcoming</SubHeading>
        {upcoming.length ? (
          <ul className="divide-y divide-line rounded-md border border-line">
            {upcoming.map((t) => (
              <UpcomingTask key={t.id} task={t} now={at} timeZone={timeZone} />
            ))}
          </ul>
        ) : (
          <p className="rounded-md border border-dashed border-line px-4 py-5 text-center text-sm text-muted">No open tasks for this client.</p>
        )}
      </div>

      <div>
        <SubHeading
          action={
            timeline.length > pinned.length + recent.length ? (
              <Button variant="link" size="sm" onClick={onAllActivity}>
                See all activity
              </Button>
            ) : null
          }
        >
          Recent activity
        </SubHeading>
        {pinned.length + recent.length ? (
          <div className="flex flex-col gap-2">
            {[...pinned, ...recent].map((item) => (
              <TimelineCard key={`${item.kind}:${item.id}`} item={item} timeZone={timeZone} />
            ))}
          </div>
        ) : (
          <p className="rounded-md border border-dashed border-line px-4 py-5 text-center text-sm text-muted">Nothing has happened with this client yet.</p>
        )}
      </div>
    </div>
  );
}

function Activities({ timeline, timeZone }: { timeline: TimelineItem[]; timeZone: string }) {
  const [filter, setFilter] = useState<"all" | TimelineKind>("all");
  const counts = new Map<TimelineKind, number>();
  for (const item of timeline) counts.set(item.kind, (counts.get(item.kind) ?? 0) + 1);
  const shown = filter === "all" ? timeline : timeline.filter((i) => i.kind === filter);
  const current = TIMELINE_FILTERS.find((f) => f.value === filter)!;

  return (
    <div className="flex flex-col gap-5">
      <div className="scroll-quiet -mx-1 overflow-x-auto px-1 pb-0.5">
        <Segmented
          aria-label="Show activity of one type"
          size="sm"
          value={filter}
          onValueChange={setFilter}
          options={TIMELINE_FILTERS.map((f) => ({
            value: f.value,
            label: (
              <>
                {f.label} <span className="font-normal tabular-nums">{f.value === "all" ? timeline.length : (counts.get(f.value) ?? 0)}</span>
              </>
            ),
          }))}
        />
      </div>
      <Timeline items={shown} timeZone={timeZone} empty={current.empty} />
    </div>
  );
}

function MattersTable({ matters }: { matters: MatterSummary[] }) {
  if (!matters.length) return <EmptyState title="No matters yet">This client&apos;s matters will show here once one is opened.</EmptyState>;
  return (
    <Table className="rounded-md border border-line">
      <THead>
        <tr>
          <TH>Number</TH>
          <TH>Matter</TH>
          <TH>Status</TH>
          <TH>Stage</TH>
          <TH>Lead</TH>
          <TH>Opened</TH>
        </tr>
      </THead>
      <TBody>
        {matters.map((m) => (
          <tr key={m.id}>
            <TD className="whitespace-nowrap text-ink-2 tabular-nums">{m.number}</TD>
            <TD className="font-medium">{m.name}</TD>
            <TD>{MATTER_STATUS[m.status]}</TD>
            <TD>{m.stage ?? <EmptyCell />}</TD>
            <TD className="whitespace-nowrap">{m.leadName ?? <EmptyCell />}</TD>
            <TD className="whitespace-nowrap tabular-nums">{dateOnly(m.openedOn)}</TD>
          </tr>
        ))}
      </TBody>
    </Table>
  );
}

/* ───────────────────────────── right: connected records ───────────────────────────── */

const CARD_LIMIT = 5;

function Connected({ matters, people, onAllMatters }: { matters: MatterSummary[]; people: PersonSummary[]; onAllMatters: () => void }) {
  return (
    <>
      <Section title="Matters" count={matters.length}>
        {matters.length ? (
          <ul className="flex flex-col">
            {matters.slice(0, CARD_LIMIT).map((m) => (
              <li key={m.id} className="py-1.5">
                <p className="flex min-w-0 gap-1.5 text-sm">
                  <span className="shrink-0 text-muted tabular-nums">{m.number}</span>
                  <span className="truncate text-ink">{m.name}</span>
                </p>
                <p className="text-xs text-muted">
                  {MATTER_STATUS[m.status]}
                  {m.stage ? ` · ${m.stage}` : null}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">No matters yet.</p>
        )}
        {matters.length > CARD_LIMIT ? (
          <Button variant="link" size="sm" onClick={onAllMatters} className="mt-1">
            See all {matters.length} matters
          </Button>
        ) : null}
      </Section>

      <Section title="People" count={people.length}>
        {people.length ? (
          <ul className="flex flex-col">
            {people.map((p) => (
              <li key={p.id} className="flex items-start gap-2.5 py-1.5">
                <Avatar name={p.name} size="sm" className="mt-0.5" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-ink">{p.name}</p>
                  {p.title ? <p className="truncate text-xs text-muted">{p.title}</p> : null}
                  {p.roles.length ? (
                    <p className="mt-1 flex flex-wrap gap-1">
                      {p.roles.map((r) => (
                        <Badge key={r}>{ROLE_LABEL[r]}</Badge>
                      ))}
                    </p>
                  ) : null}
                  {p.email ? (
                    <a href={`mailto:${p.email}`} className="mt-0.5 block truncate text-xs text-ink-2 hover:text-cta-ink hover:underline">
                      {p.email}
                    </a>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">No one at this client is on file yet.</p>
        )}
      </Section>
    </>
  );
}

/* ───────────────────────────── loading and not found ───────────────────────────── */

/** The record's shape while it loads. */
export function ClientRecordSkeleton() {
  return (
    <div aria-busy="true" className="flex min-h-0 flex-1 flex-col lg:flex-row">
      <span role="status" className="sr-only">
        Loading
      </span>
      <div className="shrink-0 border-line px-4 pt-4 lg:w-[300px] lg:border-r">
        <Skeleton className="h-4 w-16" />
        <div className="mt-5 flex items-start gap-3">
          <Skeleton className="size-12 rounded-md" />
          <div className="flex-1 pt-1">
            <Skeleton className="h-5 w-36" />
            <Skeleton className="mt-2 h-3.5 w-28" />
          </div>
        </div>
        <Skeleton className="mt-4 h-3.5 w-44" />
        <Skeleton className="mt-2 h-3.5 w-32" />
        <div className="mt-5 flex gap-4">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="size-9 rounded-md" />
          ))}
        </div>
        <div className="mt-6 flex flex-col gap-4 border-t border-line pt-4">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i}>
              <Skeleton className="h-3 w-24" />
              <Skeleton className="mt-1.5 h-4 w-36" />
            </div>
          ))}
        </div>
      </div>
      <div className="min-w-0 flex-1 px-4 pt-3 md:px-6">
        <div className="flex gap-5 border-b border-line pb-3">
          {["w-16", "w-16", "w-14"].map((w, i) => (
            <Skeleton key={i} className={clsx("h-4", w)} />
          ))}
        </div>
        <div className="mt-6 grid grid-cols-2 gap-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-16 rounded-md" />
          ))}
        </div>
        <Skeleton className="mt-8 h-4 w-24" />
        <Skeleton className="mt-3 h-24 rounded-md" />
        <Skeleton className="mt-8 h-4 w-28" />
        <Skeleton className="mt-3 h-28 rounded-md" />
      </div>
    </div>
  );
}

/** Where a record that isn't there sends you: back to the list as you left it. */
export function BackToClients() {
  const listHref = useClientListHref();
  return (
    <Link href={listHref} className={buttonClass("secondary")}>
      Back to clients
    </Link>
  );
}

/** When the record couldn't be read: what happened, and a way to try again. */
export function ClientRecordLoadError() {
  const router = useRouter();
  return (
    <div className="flex flex-1 flex-col items-center justify-center px-6 py-14 text-center">
      <h1 className="text-lg font-semibold text-ink">Couldn&apos;t load this client</h1>
      <p className="mt-1.5 max-w-sm text-sm text-muted">The record didn&apos;t load. Try again in a moment.</p>
      <div className="mt-5 flex gap-2">
        <Button variant="primary" onClick={() => router.refresh()}>
          Try again
        </Button>
        <BackToClients />
      </div>
    </div>
  );
}
