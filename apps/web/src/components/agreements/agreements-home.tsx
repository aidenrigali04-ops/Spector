"use client";

import { agreementsHref, isNarrowed, STATUS_INFO, STATUS_ORDER, type AgreementsQuery } from "@spector/core/agreements";
import { clsx } from "clsx";
import { ArrowDownUp, BarChart3, ChevronDown, FileSignature, Inbox, LayoutGrid, List, Plus, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useOptimistic, useRef, useState, useTransition } from "react";
import type { WaitingOnYou } from "@/server/agreements/desk";
import type { AgreementRow, AgreementTemplate, StatusCounts } from "@/server/agreements/queries";
import type { PreviewLine } from "@/server/docs/queries";
import { ProductLogo } from "../brand/logos";
import {
  Button,
  buttonClass,
  Callout,
  EmptyState,
  Menu,
  MenuContent,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
  pillClasses,
  Segmented,
  Skeleton,
} from "../ui";
import { AgreementTable } from "./agreements-table";
import { IntakeQueueSection, type IntakeQueue } from "./desk-intake";
import { AgreementCards } from "./desk-recent";
import { DeskSearch } from "./desk-search";
import { StartAnAgreement } from "./desk-start";
import { WaitingOnYouSection } from "./desk-waiting";
import { NewAgreementDialog } from "./new-agreement-dialog";
import { STATUS_ICON } from "./status-pill";

/*
 * Agreements' home, a document desk: a page to start from, what waits on the reader, then their recent agreements as
 * pages. It opens on the reader's own; Whole firm shows everyone's. A search or a filter puts its results first and
 * the rest away. The address holds all of it, so a link or Back comes to the same desk.
 */

const SORTS: Record<AgreementsQuery["sort"], string> = {
  activity: "Last activity",
  created: "Date created",
  title: "Name",
  value: "Value",
};

export interface DeskProps {
  query: AgreementsQuery;
  agreements: AgreementRow[];
  counts: StatusCounts;
  /** More match than are shown. */
  more: boolean;
  /** What waits on the reader. Null while a search or a filter is on: its results are the page. */
  waiting: { items: WaitingOnYou[]; total: number } | null;
  /** Signed engagements with no matter, for the reader to file (slice 27). Null with none, or while narrowed. */
  intake?: IntakeQueue | null;
  /** The first lines of each agreement drawn as a page, by id. */
  previews: Record<string, PreviewLine[]>;
  templates: AgreementTemplate[];
  /** One can be described in words, for Spector to find the template ("agreements-draft"). */
  describes?: boolean;
  clientName: string | null;
  /** The matter the list is narrowed to, by number and name. */
  matterName: string | null;
  reader: { id: string; email: string };
  timeZone: string;
  /** When the page was read: every "2 hours ago" counts from it. */
  now: string;
  /** Messages in the outbox still to be sent on. */
  outbox: number;
  /** The firm has agreements the reader can see, whoever's they are. */
  firmHasAny: boolean;
}

export function AgreementsHome(props: DeskProps) {
  const { query, agreements, counts, waiting, previews, templates, reader, timeZone, outbox, firmHasAny } = props;
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [creating, setCreating] = useState<{ template: AgreementTemplate | null } | null>(null);
  const now = useMemo(() => new Date(props.now), [props.now]);
  const heading = useId();
  const narrowed = isNarrowed(query);
  // The last desk asked for, which may still be loading: the next change adds to it, so a filter picked while a
  // search loads keeps the search. The controls show it at once; the agreements follow.
  const asked = useRef(query);
  useEffect(() => {
    asked.current = query;
  }, [query]);
  const [shown, showNext] = useOptimistic(query);
  const go = (q: Partial<AgreementsQuery>) => {
    const next = { ...asked.current, ...q };
    asked.current = next;
    startTransition(() => {
      showNext(next);
      router.replace(agreementsHref(next), { scroll: false });
    });
  };
  const wholeFirm = () => go({ owner: "anyone" });
  /** The desk as it opens, in the order and layout it has. */
  const clear = () => go({ q: "", status: "all", client: null, matter: null, owner: shown.owner === "turn" ? "me" : shown.owner });
  const count = query.status === "all" ? counts.all : counts[query.status];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-4 py-2.5 md:flex-nowrap md:px-6">
        <ProductLogo product="agreements" size={28} />
        <h1 className="text-xl font-semibold text-ink max-md:mr-auto">Agreements</h1>
        <DeskSearch value={query.q} onSearch={(q) => go({ q })} />
        <Segmented
          aria-label="Whose agreements"
          className="shrink-0 max-md:order-last"
          // "Waiting on you" is neither: its pill says so, and either of these leaves it.
          value={shown.owner === "turn" ? ("" as "me") : shown.owner}
          onValueChange={(owner) => go({ owner })}
          options={[
            { value: "me", label: "Mine" },
            { value: "anyone", label: "Whole firm" },
          ]}
        />
        <Link href="/agreements/reports" className={clsx(buttonClass("ghost"), "shrink-0")}>
          <BarChart3 aria-hidden />
          <span className="max-sm:sr-only">Reports</span>
        </Link>
        <Link href="/agreements/outbox" className={clsx(buttonClass("ghost"), "shrink-0")}>
          <Inbox aria-hidden />
          <span className="max-sm:sr-only">Outbox</span>
          {outbox > 0 ? (
            <span className="rounded-full bg-cta px-1.5 text-[11px] leading-[18px] font-semibold text-cta-fg tabular-nums">
              {outbox}
              <span className="sr-only"> to send on</span>
            </span>
          ) : null}
        </Link>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-7 px-4 pt-5 pb-12 md:px-6">
          {narrowed ? null : <StartAnAgreement viewerId={reader.id} templates={templates} onStart={(template) => setCreating({ template })} />}
          {props.intake ? <IntakeQueueSection queue={props.intake} /> : null}
          {waiting ? (
            <WaitingOnYouSection items={waiting.items} total={waiting.total} previews={previews} reader={reader} now={now} timeZone={timeZone} />
          ) : null}

          <section aria-labelledby={heading}>
            <div className="flex flex-wrap items-center gap-1.5">
              <h2 id={heading} aria-live="polite" className="mr-auto text-[15px] font-semibold text-ink">
                {narrowed ? `${count} ${count === 1 ? "agreement" : "agreements"}${query.owner === "me" ? " of yours" : ""}` : "Recent"}
              </h2>
              {query.owner === "turn" ? <FilterPill label="Waiting on you" remove="Show the whole firm's" onRemove={wholeFirm} /> : null}
              {query.client ? <FilterPill label={props.clientName ?? "A client"} remove="Show every client" onRemove={() => go({ client: null })} /> : null}
              {query.matter ? <FilterPill label={props.matterName ?? "A matter"} remove="Show every matter" onRemove={() => go({ matter: null })} /> : null}
              <StatusMenu status={shown.status} counts={counts} onPick={(status) => go({ status })} />
              <Menu>
                <MenuTrigger asChild>
                  <Button variant="ghost" aria-label={`Sort: ${SORTS[shown.sort]}`}>
                    <ArrowDownUp aria-hidden />
                    <span className="max-sm:sr-only">{SORTS[shown.sort]}</span>
                  </Button>
                </MenuTrigger>
                <MenuContent align="end">
                  <MenuRadioGroup value={shown.sort} onValueChange={(v) => go({ sort: v as AgreementsQuery["sort"] })}>
                    {Object.entries(SORTS).map(([value, label]) => (
                      <MenuRadioItem key={value} value={value}>
                        {label}
                      </MenuRadioItem>
                    ))}
                  </MenuRadioGroup>
                </MenuContent>
              </Menu>
              <Segmented
                aria-label="Layout"
                value={shown.layout}
                onValueChange={(layout) => go({ layout })}
                options={[
                  {
                    value: "grid",
                    label: (
                      <>
                        <LayoutGrid aria-hidden />
                        <span className="sr-only">Grid</span>
                      </>
                    ),
                  },
                  {
                    value: "list",
                    label: (
                      <>
                        <List aria-hidden />
                        <span className="sr-only">List</span>
                      </>
                    ),
                  },
                ]}
              />
              {/* The strip to start one from is put away while a search or a filter is on. */}
              {narrowed ? (
                <Button variant="secondary" onClick={() => setCreating({ template: null })}>
                  <Plus aria-hidden />
                  <span className="max-sm:sr-only">New agreement</span>
                </Button>
              ) : null}
            </div>

            <div className={clsx("mt-3 transition-opacity", pending && "opacity-60")} aria-busy={pending}>
              {agreements.length === 0 ? (
                <Nothing query={query} firmHasAny={firmHasAny} onWholeFirm={wholeFirm} onClear={clear} />
              ) : query.layout === "list" ? (
                <AgreementTable agreements={agreements} now={now} timeZone={timeZone} />
              ) : (
                <AgreementCards agreements={agreements} previews={previews} reader={reader} now={now} timeZone={timeZone} />
              )}
              {props.more ? (
                <More said={`Showing the first ${agreements.length}.`} offer={query.layout === "grid" ? "Show more in a list" : null} onOffer={() => go({ layout: "list" })}>
                  Search or filter to find others.
                </More>
              ) : null}
              {agreements.length > 0 && narrowed && query.owner === "me" ? (
                <More said="These are yours." offer="Look through the whole firm's" onOffer={wholeFirm} />
              ) : null}
            </div>
          </section>
        </div>
      </div>

      <NewAgreementDialog
        open={creating !== null}
        initialTemplate={creating?.template ?? null}
        templates={templates}
        describes={props.describes}
        onOpenChange={(open) => {
          if (!open) setCreating(null);
        }}
      />
    </div>
  );
}

/** A line under the agreements: what's shown, and the way to the rest (or, with no button for it, the words). */
function More({ said, offer, onOffer, children }: { said: string; offer: string | null; onOffer: () => void; children?: React.ReactNode }) {
  return (
    <p className="mt-4 text-sm text-muted">
      {said}{" "}
      {offer ? (
        <button type="button" className="font-medium text-cta hover:underline" onClick={onOffer}>
          {offer}
        </button>
      ) : (
        children
      )}
    </p>
  );
}

/** Nothing to show, and the way to something: the whole firm's, every status, or a first one. */
function Nothing({ query, firmHasAny, onWholeFirm, onClear }: { query: AgreementsQuery; firmHasAny: boolean; onWholeFirm: () => void; onClear: () => void }) {
  const asked = query.q !== "" || query.status !== "all" || query.client !== null || query.matter !== null;
  const status = query.status === "all" ? null : STATUS_INFO[query.status];
  if (!asked) {
    if (query.owner === "turn")
      return (
        <EmptyState title="Nothing is waiting on you" action={<Button onClick={onClear}>Back to your agreements</Button>}>
          What you need to sign, approve or change shows here.
        </EmptyState>
      );
    if (query.owner === "me" && firmHasAny)
      return (
        <EmptyState title="Nothing of yours yet" action={<Button onClick={onWholeFirm}>Show the whole firm&apos;s</Button>}>
          Agreements you make, send or sign show here.
        </EmptyState>
      );
    return (
      <EmptyState art={<FileSignature aria-hidden className="size-10 text-cta" />} title="No agreements yet">
        Start one above. Spector fills in the client, the matter and the lawyer from the record.
      </EmptyState>
    );
  }
  if (query.owner === "me")
    return (
      <EmptyState
        title={query.q ? `Nothing of yours for “${query.q}”` : `No ${status ? `${status.label.toLowerCase()} ` : ""}agreements of yours`}
        action={
          <>
            <Button variant="primary" onClick={onWholeFirm}>
              Look through the whole firm&apos;s
            </Button>
            <Button onClick={onClear}>Clear filters</Button>
          </>
        }
      >
        {query.q ? "Someone else at the firm may have it." : status?.hint}
      </EmptyState>
    );
  return (
    <EmptyState
      title={query.q ? `Nothing found for “${query.q}”` : `No ${status ? `${status.label.toLowerCase()} ` : ""}agreements${query.owner === "turn" ? " waiting on you" : ""}`}
      action={<Button onClick={onClear}>Clear filters</Button>}
    >
      {query.q ? "Search looks in names, clients, matters and the text. Try fewer words." : status?.hint}
    </EmptyState>
  );
}

/** Which agreements, by where they stand, each with how many there are. */
function StatusMenu({ status, counts, onPick }: { status: AgreementsQuery["status"]; counts: StatusCounts; onPick: (s: AgreementsQuery["status"]) => void }) {
  const label = status === "all" ? "All statuses" : STATUS_INFO[status].label;
  return (
    <Menu>
      <MenuTrigger asChild>
        <button type="button" aria-label={`Status: ${label}`} className={pillClasses({ selected: status !== "all" })}>
          {label}
          <ChevronDown aria-hidden className="size-3.5" />
        </button>
      </MenuTrigger>
      <MenuContent align="end" className="min-w-[208px]">
        <MenuRadioGroup value={status} onValueChange={(v) => onPick(v as AgreementsQuery["status"])}>
          {(["all", ...STATUS_ORDER] as const).map((s) => {
            const Icon = s === "all" ? FileSignature : STATUS_ICON[s];
            return (
              <MenuRadioItem key={s} value={s}>
                <Icon aria-hidden />
                <span className="flex-1">{s === "all" ? "All statuses" : STATUS_INFO[s].label}</span>
                <span className="text-xs text-muted tabular-nums">{counts[s]}</span>
              </MenuRadioItem>
            );
          })}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
}

function FilterPill({ label, remove, onRemove }: { label: string; remove: string; onRemove: () => void }) {
  return (
    <span className={clsx(pillClasses({ selected: true }), "max-w-[260px] pr-1")}>
      <span className="truncate">{label}</span>
      <button
        type="button"
        aria-label={remove}
        title={remove}
        className="ml-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full hover:bg-surface-strong"
        onClick={onRemove}
      >
        <X aria-hidden className="size-3.5" />
      </button>
    </span>
  );
}

/** The desk while it loads: the header, pages to start from and recent ones, in their places. */
export function AgreementsHomeSkeleton() {
  return (
    <div className="flex min-h-0 flex-1 flex-col" role="status" aria-busy aria-label="Loading agreements">
      <div className="flex shrink-0 items-center gap-3 border-b border-line px-4 py-2.5 md:px-6">
        <ProductLogo product="agreements" size={28} />
        <span className="text-xl font-semibold text-ink">Agreements</span>
        <Skeleton className="mx-auto h-10 w-full max-w-[560px] rounded-lg max-md:hidden" />
        <Skeleton className="h-8 w-40 max-md:ml-auto" />
      </div>
      <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-7 overflow-hidden px-4 pt-5 md:px-6">
        <div>
          <Skeleton className="h-5 w-36" />
          <div className="mt-4 flex gap-4 overflow-hidden">
            {Array.from({ length: 7 }, (_, i) => (
              <div key={i} className="w-[124px] shrink-0">
                <Skeleton className="h-[160px] w-full rounded-md" />
                <Skeleton className="mt-2 h-4 w-20" />
              </div>
            ))}
          </div>
        </div>
        <div>
          <Skeleton className="h-5 w-20" />
          <div className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-x-4 gap-y-5">
            {Array.from({ length: 10 }, (_, i) => (
              <div key={i}>
                <Skeleton className="h-32 w-full rounded-md" />
                <Skeleton className="mt-2 h-4 w-32 max-w-full" />
                <Skeleton className="mt-1.5 h-3 w-24" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function AgreementsHomeError() {
  return (
    <div className="mx-auto w-full max-w-[1100px] px-4 pt-6 md:px-6">
      <Callout tone="danger" title="Agreements didn't load">
        Reload the page. If it keeps happening, the firm database may be unreachable.
      </Callout>
    </div>
  );
}
