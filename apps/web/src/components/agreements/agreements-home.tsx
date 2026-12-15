"use client";

import {
  agreementsHref,
  ago,
  lastStepText,
  money,
  STATUS_INFO,
  STATUS_ORDER,
  until,
  type AgreementsQuery,
} from "@spector/core/agreements";
import { clsx } from "clsx";
import { ArrowDownUp, BarChart3, Copy, FileSignature, Inbox, LayoutTemplate, Library, MoreHorizontal, Plus, Search, Trash2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { agreementAction } from "@/app/(paper)/(app)/agreements/actions";
import type { AgreementRow, AgreementTemplate, StatusCounts } from "@/server/agreements/queries";
import { useShell } from "../shell/shell-context";
import {
  Badge,
  Button,
  buttonClass,
  Callout,
  EmptyState,
  Input,
  Menu,
  MenuContent,
  MenuItem,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
  pillClasses,
  Skeleton,
} from "../ui";
import { NewAgreementDialog } from "./new-agreement-dialog";
import { RecipientStack } from "./recipients";
import { STATUS_ICON, StatusPill } from "./status-pill";

/*
 * Agreements' home, as PandaDoc's documents list: the status list on the left with each count, then search, owner,
 * client and sort, then the agreements, newest activity first. Each row names its client and matter, its status,
 * who it's waiting on (each recipient's mark), its value, its owner and its last step. A row opens the agreement.
 */

const SEARCH_DELAY = 250;

const SORTS: { value: AgreementsQuery["sort"]; label: string }[] = [
  { value: "activity", label: "Last activity" },
  { value: "created", label: "Date created" },
  { value: "title", label: "Name" },
  { value: "value", label: "Value" },
];

export function AgreementsHome({
  query,
  agreements,
  counts,
  more,
  templates,
  clientName,
  matterName = null,
  viewerId,
  timeZone,
  waiting = 0,
  yourTurn = 0,
}: {
  query: AgreementsQuery;
  agreements: AgreementRow[];
  counts: StatusCounts;
  more: boolean;
  templates: AgreementTemplate[];
  clientName: string | null;
  /** The matter the list is narrowed to, by number and name. */
  matterName?: string | null;
  viewerId: string;
  timeZone: string;
  /** Messages in the outbox still to be sent on. */
  waiting?: number;
  /** Agreements waiting on the reader to sign or approve now. */
  yourTurn?: number;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [creating, setCreating] = useState<{ template: AgreementTemplate | null } | null>(null);
  const go = (q: Partial<AgreementsQuery>) =>
    startTransition(() => router.replace(agreementsHref({ ...query, ...q }), { scroll: false }));

  // The search box follows the address, and the address follows typing once it rests.
  const [text, setText] = useState(query.q);
  const [seen, setSeen] = useState(query.q);
  if (query.q !== seen) {
    setSeen(query.q);
    setText(query.q);
  }
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const onType = (value: string) => {
    setText(value);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => go({ q: value }), SEARCH_DELAY);
  };

  const filtered = query.q !== "" || query.owner !== "anyone" || query.client !== null || query.matter !== null;
  const empty = counts.all === 0 && !filtered;
  void viewerId;

  return (
    <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[1280px] px-4 pt-4 pb-12 md:px-8">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl font-semibold text-ink">Agreements</h1>
            <p className="mt-0.5 text-sm text-muted">
              Engagement letters, fee agreements and NDAs, sent for signature and tracked until signed.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Link href="/agreements/templates" className={buttonClass("ghost")}>
              <LayoutTemplate aria-hidden />
              Templates
            </Link>
            <Link href="/agreements/clauses" className={buttonClass("ghost")}>
              <Library aria-hidden />
              Clauses
            </Link>
            <Link href="/agreements/reports" className={buttonClass("ghost")}>
              <BarChart3 aria-hidden />
              Reports
            </Link>
            <Link href="/agreements/outbox" className={buttonClass("secondary")}>
              <Inbox aria-hidden />
              Outbox
              {waiting > 0 ? (
                <span className="rounded-full bg-cta px-1.5 text-[11px] leading-[18px] font-semibold text-cta-fg tabular-nums" aria-label={`${waiting} waiting`}>
                  {waiting}
                </span>
              ) : null}
            </Link>
            <Button variant="primary" onClick={() => setCreating({ template: null })}>
              <Plus aria-hidden />
              New agreement
            </Button>
          </div>
        </header>

        {empty ? (
          <FirstAgreement templates={templates} onStart={(template) => setCreating({ template })} />
        ) : (
          <div className="mt-5 grid gap-5 md:grid-cols-[188px_minmax(0,1fr)]">
            <StatusList query={query} counts={counts} />

            <section aria-label="Agreements" className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-[220px] flex-1">
                  <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-icon" />
                  <Input
                    type="search"
                    aria-label="Search agreements"
                    placeholder="Search by name, client or text"
                    value={text}
                    onChange={(e) => onType(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape" && text) {
                        e.preventDefault();
                        onType("");
                      }
                    }}
                    className="pl-8"
                  />
                </div>
                <div role="group" aria-label="Owner" className="flex items-center gap-1.5">
                  {(["anyone", "me", "turn"] as const)
                    // "Your turn" shows while something waits on the reader, or while it's the filter.
                    .filter((o) => o !== "turn" || yourTurn > 0 || query.owner === "turn")
                    .map((o) => (
                      <button
                        key={o}
                        type="button"
                        aria-pressed={query.owner === o}
                        className={pillClasses({ selected: query.owner === o })}
                        onClick={() => go({ owner: o })}
                      >
                        {o === "anyone" ? "Anyone's" : o === "me" ? "Mine" : "Your turn"}
                        {o === "turn" && yourTurn > 0 ? (
                          <span className="ml-1 rounded-full bg-cta px-1.5 text-[11px] leading-4 font-semibold text-cta-fg tabular-nums">{yourTurn}</span>
                        ) : null}
                      </button>
                    ))}
                </div>
                {query.client ? (
                  <span className={clsx(pillClasses({ selected: true }), "pr-1")}>
                    {clientName ?? "A client"}
                    <button
                      type="button"
                      aria-label="Show every client"
                      className="ml-0.5 inline-flex size-5 items-center justify-center rounded-full hover:bg-surface-strong"
                      onClick={() => go({ client: null })}
                    >
                      <X aria-hidden className="size-3.5" />
                    </button>
                  </span>
                ) : null}
                {query.matter ? (
                  <span className={clsx(pillClasses({ selected: true }), "pr-1")}>
                    {matterName ?? "A matter"}
                    <button
                      type="button"
                      aria-label="Show every matter"
                      className="ml-0.5 inline-flex size-5 items-center justify-center rounded-full hover:bg-surface-strong"
                      onClick={() => go({ matter: null })}
                    >
                      <X aria-hidden className="size-3.5" />
                    </button>
                  </span>
                ) : null}
                <Menu>
                  <MenuTrigger asChild>
                    <Button variant="ghost" size="md" aria-label={`Sort: ${SORTS.find((s) => s.value === query.sort)!.label}`}>
                      <ArrowDownUp aria-hidden />
                      {SORTS.find((s) => s.value === query.sort)!.label}
                    </Button>
                  </MenuTrigger>
                  <MenuContent align="end">
                    <MenuRadioGroup value={query.sort} onValueChange={(v) => go({ sort: v as AgreementsQuery["sort"] })}>
                      {SORTS.map((s) => (
                        <MenuRadioItem key={s.value} value={s.value}>
                          {s.label}
                        </MenuRadioItem>
                      ))}
                    </MenuRadioGroup>
                  </MenuContent>
                </Menu>
              </div>

              <div className={clsx("mt-3 transition-opacity", pending && "opacity-60")} aria-busy={pending}>
                {agreements.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-line-ink">
                    <EmptyState
                      title={filtered ? "No agreements match" : `No ${STATUS_INFO[query.status as keyof typeof STATUS_INFO]?.label.toLowerCase() ?? ""} agreements`}
                      action={
                        filtered ? (
                          <Button onClick={() => go({ q: "", owner: "anyone", client: null, matter: null })}>Clear filters</Button>
                        ) : undefined
                      }
                    >
                      {filtered ? "Try other words, or show everyone's." : STATUS_INFO[query.status as keyof typeof STATUS_INFO]?.hint}
                    </EmptyState>
                  </div>
                ) : (
                  <AgreementTable agreements={agreements} timeZone={timeZone} />
                )}
                {more ? <p className="mt-3 text-xs text-muted">Showing the first 200. Search or filter to find others.</p> : null}
              </div>
            </section>
          </div>
        )}
      </div>

      <NewAgreementDialog
        open={creating !== null}
        initialTemplate={creating?.template ?? null}
        templates={templates}
        onOpenChange={(open) => {
          if (!open) setCreating(null);
        }}
      />
    </div>
  );
}

function StatusList({ query, counts }: { query: AgreementsQuery; counts: StatusCounts }) {
  const items: { value: AgreementsQuery["status"]; label: string; count: number }[] = [
    { value: "all", label: "All agreements", count: counts.all },
    ...STATUS_ORDER.map((s) => ({ value: s, label: STATUS_INFO[s].label, count: counts[s] })),
  ];
  return (
    <nav aria-label="Status">
      <ul className="scroll-quiet flex gap-1 overflow-x-auto md:flex-col md:overflow-visible">
        {items.map((item) => {
          const current = query.status === item.value;
          const Icon = item.value === "all" ? FileSignature : STATUS_ICON[item.value];
          return (
            <li key={item.value} className="shrink-0">
              <Link
                href={agreementsHref({ ...query, status: item.value })}
                scroll={false}
                aria-current={current ? "page" : undefined}
                className={clsx(
                  "flex h-8 items-center gap-2 rounded-md px-2.5 text-sm transition-colors",
                  current ? "bg-cta-soft font-medium text-cta-ink" : "text-ink-2 hover:bg-surface",
                )}
              >
                <Icon aria-hidden className={clsx("size-4 shrink-0", current ? "text-cta-ink" : "text-icon")} />
                <span className="flex-1 truncate">{item.label}</span>
                <span className={clsx("text-xs tabular-nums", current ? "text-cta-ink" : "text-muted")}>{item.count}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function AgreementTable({ agreements, timeZone }: { agreements: AgreementRow[]; timeZone: string }) {
  const router = useRouter();
  const now = new Date();
  return (
    <div className="overflow-x-auto rounded-lg border border-line bg-card">
      <table className="w-full min-w-[860px] border-collapse text-sm">
        <caption className="sr-only">Agreements</caption>
        <thead>
          <tr className="text-left">
            {["Name", "Status", "Recipients", "Value", "Owner", "Last activity", ""].map((h, i) => (
              <th
                key={h || i}
                scope="col"
                className={clsx(
                  "h-9 border-b border-line px-3 text-xs font-medium whitespace-nowrap text-muted first:pl-4 last:pr-2",
                  h === "Value" && "text-right",
                )}
              >
                {h || <span className="sr-only">Actions</span>}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {agreements.map((a) => (
            <tr
              key={a.id}
              className="group cursor-pointer hover:bg-surface/60"
              onClick={(e) => {
                if ((e.target as HTMLElement).closest("a,button,[role=menu]")) return;
                router.push(`/agreements/${a.id}`);
              }}
            >
              <td className="border-b border-line py-2.5 pr-3 pl-4">
                <Link href={`/agreements/${a.id}`} className="font-medium text-ink hover:underline">
                  {a.title}
                </Link>
                <p className="mt-0.5 truncate text-xs text-muted">
                  {a.client_name}
                  {a.matter_number ? ` · ${a.matter_number} ${a.matter_title}` : ""}
                </p>
              </td>
              <td className="border-b border-line px-3">
                <div className="flex flex-col items-start gap-0.5">
                  <span className="flex items-center gap-1.5">
                    <StatusPill status={a.status} />
                    {/* The reader's to sign or approve now, as the database's turn rule says; or a draft's approval. */}
                    {a.approval_hold === "mine" ? (
                      <Badge tone="blue">Your approval</Badge>
                    ) : a.my_turn ? (
                      <Badge tone="blue">Your turn</Badge>
                    ) : a.approval_hold === "pending" ? (
                      <Badge>Awaiting approval</Badge>
                    ) : a.approval_hold === "changes" ? (
                      <Badge tone="warn">Changes asked</Badge>
                    ) : null}
                  </span>
                  {a.expires_at && (a.status === "sent" || a.status === "viewed") ? (
                    <span className="text-[11px] text-muted">Expires {until(a.expires_at, now, timeZone)}</span>
                  ) : null}
                </div>
              </td>
              <td className="border-b border-line px-3">
                <RecipientStack recipients={a.recipients} />
              </td>
              <td className="border-b border-line px-3 text-right tabular-nums">
                {a.value_cents !== null ? money(a.value_cents, a.currency) : <span className="text-faint">—</span>}
              </td>
              <td className="border-b border-line px-3 whitespace-nowrap text-ink-2">{a.owner_name ?? "—"}</td>
              <td className="border-b border-line px-3">
                <p className="truncate text-ink-2">{lastStepText(a.last_event_kind, a.last_event_actor)}</p>
                <p className="text-xs text-muted">{ago(a.last_activity_at, now, timeZone)}</p>
              </td>
              <td className="border-b border-line pr-2 pl-1">
                <RowMenu agreement={a} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RowMenu({ agreement }: { agreement: AgreementRow }) {
  const router = useRouter();
  const { notify } = useShell();
  const remove = async () => {
    const r = await agreementAction("delete_agreement", { agreement_id: agreement.id });
    if (!r.ok) {
      notify(r.message);
      return;
    }
    notify(`Moved “${agreement.title}” to the trash`);
    router.refresh();
  };
  const duplicate = async () => {
    const r = await agreementAction("duplicate_agreement", { agreement_id: agreement.id });
    if (!r.ok) {
      notify(r.message);
      return;
    }
    notify(`Made a copy of “${agreement.title}”`);
    router.push(`/agreements/${(r.data as { agreement_id: string }).agreement_id}`);
  };
  return (
    <Menu>
      <MenuTrigger asChild>
        <button
          type="button"
          aria-label={`More for ${agreement.title}`}
          className="inline-flex size-8 items-center justify-center rounded-md text-icon opacity-70 group-hover:opacity-100 hover:bg-surface-strong focus-visible:opacity-100"
        >
          <MoreHorizontal aria-hidden className="size-4" />
        </button>
      </MenuTrigger>
      <MenuContent align="end">
        <MenuItem onSelect={() => router.push(`/agreements/${agreement.id}`)}>Open</MenuItem>
        <MenuItem onSelect={() => router.push(agreementsHref({ client: agreement.client_id }))}>
          More for {agreement.client_name}
        </MenuItem>
        <MenuItem onSelect={duplicate}>
          <Copy aria-hidden />
          Duplicate
        </MenuItem>
        <MenuItem onSelect={remove} destructive>
          <Trash2 aria-hidden />
          Move to trash
        </MenuItem>
      </MenuContent>
    </Menu>
  );
}

function FirstAgreement({
  templates,
  onStart,
}: {
  templates: AgreementTemplate[];
  onStart: (t: AgreementTemplate) => void;
}) {
  return (
    <div className="mt-6 rounded-lg border border-dashed border-line-ink p-6">
      <EmptyState
        art={<FileSignature aria-hidden className="size-10 text-cta" />}
        title="Send your first agreement"
      >
        Start from a template. Spector fills in the client, matter and lawyer from the record.
      </EmptyState>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {templates.slice(0, 6).map((t) => (
          <li key={t.id}>
            <button
              type="button"
              onClick={() => onStart(t)}
              className="flex w-full flex-col items-start gap-1 rounded-md border border-line bg-card p-3 text-left hover:border-cta hover:bg-surface"
            >
              <span className="text-sm font-medium text-ink">{t.name}</span>
              <span className="text-xs text-muted">{t.description}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function AgreementsHomeSkeleton() {
  return (
    <div className="mx-auto w-full max-w-[1280px] px-4 pt-4 md:px-8" aria-busy aria-label="Loading agreements">
      <Skeleton className="h-7 w-40" />
      <div className="mt-5 grid gap-5 md:grid-cols-[188px_minmax(0,1fr)]">
        <div className="hidden flex-col gap-2 md:flex">
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-7 w-full" />
          ))}
        </div>
        <div className="flex flex-col gap-2">
          <Skeleton className="h-8 w-full" />
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-14 w-full" />
          ))}
        </div>
      </div>
    </div>
  );
}

export function AgreementsHomeError() {
  return (
    <div className="mx-auto w-full max-w-[1280px] px-4 pt-6 md:px-8">
      <Callout tone="danger" title="Agreements didn't load">
        Reload the page. If it keeps happening, the firm database may be unreachable.
      </Callout>
    </div>
  );
}
