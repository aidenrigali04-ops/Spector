"use client";

import { SpectorMark } from "@/components/brand/logos";
import { FOCUS_RING } from "@/components/ui";
import { cn } from "@/lib/cn";
import { onOpenHere, readReturn, rememberLeft, takeLeft, type ConnectResult } from "@/lib/integrations/return";
import type { ToolConnections, ToolStatus } from "@/lib/integrations/tools";
import { ArrowLeft, ArrowUpRight, ChevronRight, Search, X } from "lucide-react";
import Link from "next/link";
import { Dialog } from "radix-ui";
import { useEffect, useEffectEvent, useId, useRef, useState, type ReactNode } from "react";
import {
  categoryLabel,
  COMING_SOON,
  findIntegrations,
  INTEGRATION_CATEGORIES,
  INTEGRATIONS,
  STACK_TOOLS,
  type Integration,
  type IntegrationCategory,
} from "./integrations";
import { KeepUpToDateSwitch } from "./keep-up-to-date";
import { IntegrationLogo } from "./logos";

export const INTEGRATIONS_TITLE = "Integrations";
export const INTEGRATIONS_INTRO =
  "Bring your mail, files, CRM and billing into Spector. Nothing is shared until you connect it yourself.";
export const LOST_COPY = "That took too long, so nothing was connected. Open the tool and connect it again.";
export const BRANDS_COPY =
  "Brand names and logos belong to their owners. Listing an integration doesn't mean Spector is affiliated with or endorsed by them.";

const ROUND_BUTTON = cn(
  "tap-target inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-full text-ink-2 transition-colors hover:bg-surface hover:text-ink",
  FOCUS_RING,
);

/** Which page of the overlay is open: every tool, or one of them by its id. */
export type IntegrationsPage = "all" | (string & {});

/**
 * The button on the composer: three tools' logos, stacked, which spread a little when pointed at. It opens the
 * Integrations overlay over the page: every tool as a card, and a page for each. With `page` the composer opens it
 * itself, at the tool a sentence named; `first` are the tools the sentence uses, which come to the front of the stack.
 */
export function IntegrationsButton({
  className,
  tools,
  page,
  onPage,
  first = [],
}: {
  className?: string;
  /** The member's own connections. Left out: every tool is still to come, and the server is asked nothing. */
  tools?: ToolConnections;
  page?: IntegrationsPage | null;
  onPage?: (page: IntegrationsPage | null) => void;
  first?: readonly string[];
}) {
  const [own, setOwn] = useState<IntegrationsPage | null>(null);
  const shown = page === undefined ? own : page;
  const setShown = (next: IntegrationsPage | null) => {
    setOwn(next);
    onPage?.(next);
  };
  // Back from a tool's own consent screen: its page opens again and says how it went, once. With nothing in the address
  // they came back by the browser's Back, so they didn't finish. A link to a tool's page opens it, with nothing to say.
  const [result, setResult] = useState<ConnectResult | null>(null);
  const [visit, setVisit] = useState(0);
  const openAt = useEffectEvent((tool: string, ended: ConnectResult | null) => {
    setResult(ended);
    setVisit((v) => v + 1);
    setShown(tool);
  });
  const comeBack = useEffectEvent(() => {
    const back = readReturn(window.location.href);
    const left = takeLeft();
    // Null, so Next.js keeps the cleaned address too: with its own state it would put the answer back later.
    if (back) window.history.replaceState(null, "", back.rest);
    const tool = back?.tool ?? left;
    if (tool) openAt(tool, back ? back.result : "cancelled");
  });
  useEffect(() => onOpenHere((tool) => openAt(tool, null)), []);
  useEffect(() => {
    const timer = setTimeout(() => comeBack(), 0);
    // The browser may bring the page back exactly as it was left, still busy connecting.
    const restored = (e: PageTransitionEvent) => {
      if (e.persisted) comeBack();
    };
    window.addEventListener("pageshow", restored);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pageshow", restored);
    };
  }, []);
  const used = first.flatMap((id) => INTEGRATIONS.find((t) => t.id === id) ?? []);
  const stack = [...used, ...STACK_TOOLS.filter((t) => !used.includes(t))].slice(0, STACK_TOOLS.length);
  return (
    <Dialog.Root open={shown !== null} onOpenChange={(open) => {
        setResult(null);
        setShown(open ? "all" : null);
      }}
    >
      <Dialog.Trigger
        type="button"
        title={INTEGRATIONS_TITLE}
        aria-label={`Integrations: ${STACK_TOOLS.map((t) => t.name).join(", ")} and more`}
        className={cn("tap-target group flex h-9 min-w-9 cursor-pointer items-center rounded-full px-1.5", FOCUS_RING, className)}
      >
        {/* Beside a long button, the ones there is no room for go to a second row, out of sight. */}
        <span className="-mr-1.5 flex h-7 flex-wrap content-start gap-y-2 overflow-hidden py-0.5 pr-1.5">
          {stack.map((tool, i) => (
            <span
              key={tool.id}
              className={cn(
                "relative size-6 animate-fade overflow-hidden rounded-sm ring-2 ring-card transition-transform duration-[var(--dur-slow)] ease-out",
                i === 0 && "z-3",
                i === 1 && "z-2 -ml-1 group-hover:translate-x-[3px] group-focus-visible:translate-x-[3px]",
                i === 2 && "z-1 -ml-1 group-hover:translate-x-[6px] group-focus-visible:translate-x-[6px]",
              )}
            >
              <IntegrationLogo tool={tool} className="size-6" />
            </span>
          ))}
        </span>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[var(--z-modal)] grid animate-fade place-items-center bg-[rgb(14_20_34/0.42)] sm:p-6">
          <Dialog.Content
            aria-describedby={undefined}
            className="relative flex h-dvh w-full max-w-[920px] animate-pop flex-col overflow-hidden bg-paper text-ink shadow-modal outline-none sm:h-[min(880px,100%)] sm:rounded-3xl"
          >
            <Panel key={visit} tools={tools} start={shown === "all" ? null : shown} result={result} />
          </Dialog.Content>
        </Dialog.Overlay>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** What the server said about the tools that can be connected here. Asked once, as the overlay opens. */
type Statuses = Record<string, ToolStatus> | "asking" | "failed";

/** One tool's status; null while the server is being asked. A tool with no code to connect it is never asked about. */
function statusOf(tool: Integration, all: Statuses): ToolStatus | null {
  if (!tool.built) return { on: false };
  if (all === "asking") return null;
  if (all === "failed") return { on: true, failed: true };
  return all[tool.id] ?? { on: false };
}

/** The overlay's two views. What was searched, and where the list was, are kept while a tool's page is open. */
function Panel({ tools, start, result }: { tools?: ToolConnections; start: string | null; result: ConnectResult | null }) {
  const [statuses, setStatuses] = useState<Statuses>(tools ? "asking" : {});
  useEffect(() => {
    let here = true;
    tools?.statuses().then(
      (s) => here && setStatuses(s),
      () => here && setStatuses("failed"),
    );
    return () => {
      here = false;
    };
  }, [tools]);
  const [shown, setShown] = useState<Integration | null>(() => INTEGRATIONS.find((t) => t.id === start) ?? null);
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<IntegrationCategory | null>(null);
  // Back from a tool's page: the keyboard returns to the card it was opened from, and the list to where it was.
  const [from, setFrom] = useState<string | null>(null);
  const scrolled = useRef(0);
  if (shown) {
    return (
      <ToolPage
        tool={shown}
        tools={tools}
        status={statusOf(shown, statuses)}
        onStatus={(s) => setStatuses((all) => ({ ...(typeof all === "string" ? {} : all), [shown.id]: s }))}
        result={shown.id === start && from === null ? result : null}
        onBack={() => {
          setFrom(shown.id);
          setShown(null);
        }}
      />
    );
  }
  return (
    <Directory
      statuses={statuses}
      lost={start === null && result !== null}
      query={query}
      onQuery={setQuery}
      category={category}
      onCategory={setCategory}
      returnTo={from}
      scrollStart={() => scrolled.current}
      onScrolled={(top) => {
        scrolled.current = top;
      }}
      onOpen={setShown}
    />
  );
}

function Directory({
  statuses,
  lost,
  query,
  onQuery,
  category,
  onCategory,
  returnTo,
  scrollStart,
  onScrolled,
  onOpen,
}: {
  statuses: Statuses;
  /** They came back from a tool Spector no longer knows they were connecting: it took too long, or another browser. */
  lost: boolean;
  query: string;
  onQuery: (q: string) => void;
  category: IntegrationCategory | null;
  onCategory: (c: IntegrationCategory | null) => void;
  returnTo: string | null;
  /** Where the list was, read as it comes back. */
  scrollStart: () => number;
  onScrolled: (top: number) => void;
  onOpen: (tool: Integration) => void;
}) {
  const tools = findIntegrations(query, category);
  const list = useRef<HTMLDivElement>(null);
  const countId = useId();
  useEffect(() => {
    const el = list.current;
    if (!el || !returnTo) return;
    el.scrollTop = scrollStart();
    el.querySelector<HTMLElement>(`[data-tool="${returnTo}"]`)?.focus({ preventScroll: true });
    // Once, as the list comes back.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const chips: { id: IntegrationCategory | null; label: string }[] = [{ id: null, label: "All" }, ...INTEGRATION_CATEGORIES];
  return (
    <>
      <div className="flex items-start justify-between gap-6 border-b border-line px-4 pt-6 pb-4 sm:px-8">
        <div className="flex flex-col gap-1">
          <Dialog.Title className="text-xl font-semibold">{INTEGRATIONS_TITLE}</Dialog.Title>
          <p className="text-base text-muted">{INTEGRATIONS_INTRO}</p>
        </div>
        <Dialog.Close aria-label="Close" className={cn(ROUND_BUTTON, "-mr-2")}>
          <X aria-hidden className="size-[18px]" />
        </Dialog.Close>
      </div>
      <div
        ref={list}
        onScroll={(e) => onScrolled(e.currentTarget.scrollTop)}
        className="scroll-quiet flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pt-6 pb-6 sm:px-8"
      >
        <div className="relative shrink-0">
          <Search aria-hidden className="pointer-events-none absolute top-1/2 left-4 size-[18px] -translate-y-1/2 text-icon" />
          <input
            type="search"
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            aria-label="Search integrations"
            aria-describedby={countId}
            placeholder="Search mail, files, CRM and billing tools"
            className="h-12 w-full rounded-xl border border-line-strong bg-card pr-4 pl-12 text-md text-ink outline-none placeholder:text-faint focus:border-ring focus:shadow-halo"
          />
        </div>
        {lost ? <p className="shrink-0 text-base text-ink-2">{LOST_COPY}</p> : null}
        <div role="group" aria-label="Category" className="flex shrink-0 flex-wrap gap-2">
          {chips.map((c) => {
            const on = c.id === category;
            return (
              <button
                key={c.label}
                type="button"
                aria-pressed={on}
                onClick={() => onCategory(c.id)}
                className={cn(
                  "tap-target h-9 cursor-pointer rounded-full border px-4 text-sm font-medium transition-colors",
                  on ? "border-cta-line bg-cta-soft text-cta-ink" : "border-line-strong bg-card text-ink-2 hover:border-cta-line",
                  FOCUS_RING,
                )}
              >
                {c.label}
              </button>
            );
          })}
        </div>
        <p id={countId} role="status" className="sr-only">
          {tools.length} {tools.length === 1 ? "integration" : "integrations"}
        </p>
        {tools.length > 0 ? (
          <ul className="grid shrink-0 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {tools.map((tool) => (
              <li key={tool.id} className="flex">
                <button
                  type="button"
                  data-tool={tool.id}
                  onClick={() => onOpen(tool)}
                  className={cn(
                    "group flex w-full cursor-pointer gap-3 rounded-2xl border border-line-strong bg-card p-4 text-left transition-[border-color,box-shadow,transform] duration-[var(--dur)] ease-out",
                    "hover:border-cta-line hover:shadow-raise motion-safe:hover:-translate-y-px",
                    FOCUS_RING,
                  )}
                >
                  <Tile tool={tool} className="size-11 rounded-lg" />
                  <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <span className="flex items-start gap-2">
                      <span className="min-w-0 flex-1 text-md font-semibold">{tool.name}</span>
                      <ChevronRight
                        aria-hidden
                        className="mt-1 size-4 shrink-0 text-icon transition-[transform,color] duration-[var(--dur)] ease-out group-hover:text-cta-ink motion-safe:group-hover:translate-x-0.5"
                      />
                    </span>
                    <span className="text-xs text-muted">{categoryLabel(tool.category)}</span>
                    <span className="text-sm text-muted">{tool.summary}</span>
                    <StatusChip status={statusOf(tool, statuses)} className="mt-1 self-start" />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
            <p className="text-base text-muted">
              {query.trim() ? `No integrations match “${query.trim()}”.` : "Nothing here yet."} Try a tool&apos;s name or a category.
            </p>
            <button
              type="button"
              onClick={() => {
                onQuery("");
                onCategory(null);
              }}
              className={cn("tap-target cursor-pointer rounded-sm text-sm font-medium text-cta-ink hover:underline", FOCUS_RING)}
            >
              Show all {INTEGRATIONS.length}
            </button>
          </div>
        )}
        <p className="shrink-0 text-xs text-muted">{BRANDS_COPY}</p>
      </div>
    </>
  );
}

type Doing = "connect" | "disconnect" | null;

/** What to say about a connection: how the last step went, or how things stand. */
export function connectionLine(name: string, status: ToolStatus | null, said: ConnectResult | "disconnected" | "stuck" | null): string {
  if (!status) return `Checking your ${name} connection…`;
  if (!status.on) return `Connecting ${name} is coming soon. Nothing is shared until you connect it yourself.`;
  if (said === "stuck") return `${name} couldn't be disconnected. Try again in a moment.`;
  if (said === "failed") return `${name} wasn't connected. Try again in a moment.`;
  const c = "failed" in status ? null : status.connection;
  if (said === "cancelled" && (!c || c.expired)) return `You didn't finish connecting ${name}, so nothing is shared.`;
  if ("failed" in status) return `Spector couldn't check your ${name} connection. Try again in a moment.`;
  if (c?.expired) return `${name} stopped accepting the connection. Connect it again to carry on.`;
  if (c) return `${c.account ? `Connected to ${c.account}.` : `${name} is connected.`} Only you can use this connection.`;
  if (said === "disconnected") return `${name} is disconnected. To remove Spector there too, open your connected apps in ${name}.`;
  return `You'll approve this in ${name}. Nothing is shared until you do.`;
}

function ToolPage({
  tool,
  tools,
  status,
  onStatus,
  result,
  onBack,
}: {
  tool: Integration;
  tools?: ToolConnections;
  status: ToolStatus | null;
  onStatus: (status: ToolStatus) => void;
  result: ConnectResult | null;
  onBack: () => void;
}) {
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => back.current?.focus({ preventScroll: true }), []);
  const [said, setSaid] = useState<Parameters<typeof connectionLine>[2]>(result);
  const [doing, setDoing] = useState<Doing>(null);
  const on = status?.on ?? false;
  const connection = status?.on && !("failed" in status) ? status.connection : null;
  const connected = connection !== null && !connection.expired;
  const updates = tools?.updates?.[tool.id];

  async function connect() {
    if (!tools) return;
    setDoing("connect");
    setSaid(null);
    const started = await tools.connect(tool.id).catch(() => ({ ok: false as const }));
    // The button stays busy while the browser leaves for the tool's own page.
    if (started.ok) {
      rememberLeft(tool.id);
      return window.location.assign(started.url);
    }
    setDoing(null);
    setSaid("failed");
  }
  async function disconnect() {
    if (!tools) return;
    setDoing("disconnect");
    const { ok } = await tools.disconnect(tool.id).catch(() => ({ ok: false }));
    if (ok) onStatus({ on: true, connection: null });
    setSaid(ok ? "disconnected" : "stuck");
    setDoing(null);
  }
  return (
    <>
      <div className="flex items-center justify-between border-b border-line py-3 pr-4 pl-3 sm:pr-6">
        <button
          ref={back}
          type="button"
          onClick={onBack}
          className={cn(
            "tap-target inline-flex h-9 cursor-pointer items-center gap-2 rounded-full pr-4 pl-3 text-base font-medium text-ink-2 transition-colors hover:bg-surface hover:text-ink",
            FOCUS_RING,
          )}
        >
          <ArrowLeft aria-hidden className="size-[18px]" />
          All integrations
        </button>
        <Dialog.Close aria-label="Close" className={ROUND_BUTTON}>
          <X aria-hidden className="size-[18px]" />
        </Dialog.Close>
      </div>
      <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto">
        <Banner tool={tool} />
        <div className="flex flex-col gap-6 px-4 pt-6 pb-8 sm:px-8">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
            <Tile tool={tool} className="size-[88px] rounded-3xl" />
            <div className="flex min-w-64 flex-1 flex-col gap-2">
              <Dialog.Title className="text-3xl font-semibold">{tool.name}</Dialog.Title>
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex h-6 items-center rounded-full bg-surface px-3 text-xs font-medium text-ink-2">{tool.type}</span>
                <StatusChip status={status} />
              </div>
              <p className="text-md text-ink-2">{tool.summary}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {connected && tool.next ? (
                <Link
                  href={tool.next.href}
                  className={cn("inline-flex h-11 items-center rounded-full bg-cta px-6 text-base font-semibold text-cta-fg transition-colors hover:bg-cta-hover", FOCUS_RING)}
                >
                  {tool.next.label}
                </Link>
              ) : null}
              <button
                type="button"
                disabled={!on || doing !== null}
                aria-busy={doing !== null}
                onClick={connected ? disconnect : connect}
                className={cn(
                  "h-11 rounded-full px-6 text-base font-semibold transition-colors",
                  on && !connected
                    ? "bg-cta text-cta-fg enabled:cursor-pointer enabled:hover:bg-cta-hover disabled:opacity-60"
                    : "bg-surface text-muted enabled:cursor-pointer enabled:text-ink enabled:hover:bg-surface-2",
                  FOCUS_RING,
                )}
              >
                {doing === "connect" ? "Connecting…" : doing === "disconnect" ? "Disconnecting…" : connected ? "Disconnect" : connection?.expired ? "Connect again" : "Connect"}
              </button>
              <a
                href={`https://${tool.site}`}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(
                  "inline-flex h-11 items-center gap-2 rounded-full border border-line-strong bg-card px-4 text-base font-medium text-ink transition-colors hover:bg-surface",
                  FOCUS_RING,
                )}
              >
                {tool.site}
                <ArrowUpRight aria-hidden className="size-4 text-icon" />
                <span className="sr-only">(opens in a new tab)</span>
              </a>
            </div>
          </div>
          <p role="status" className="text-base text-muted">
            {connectionLine(tool.name, status, said)}
          </p>
          {updates && connection ? <KeepUpToDateSwitch tool={tool.name} updates={updates} connected={connected} history className="flex flex-col gap-2 border-t border-line pt-6" /> : null}
          <Facts
            title="What it will do"
            facts={[
              ["Status", statusWord(status)],
              ["Access", tool.access],
              ["Syncs", tool.syncs],
              ["Used for", tool.usedFor],
            ]}
          />
          <section className="flex flex-col gap-3">
            <h3 className="text-lg font-semibold">About {tool.name}</h3>
            <p className="max-w-prose text-md text-ink-2">{tool.about}</p>
          </section>
        </div>
      </div>
    </>
  );
}

function Facts({ title, facts }: { title: string; facts: [string, ReactNode][] }) {
  return (
    <section className="flex flex-col gap-4 border-t border-line pt-6">
      <h3 className="text-lg font-semibold">{title}</h3>
      <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {facts.map(([term, value]) => (
          <div key={term} className="flex flex-col gap-1">
            <dt className="text-sm text-muted">{term}</dt>
            <dd className="text-md font-medium">{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Tile({ tool, className }: { tool: Integration; className: string }) {
  return (
    <span className={cn("shrink-0 overflow-hidden shadow-raise", className)}>
      <IntegrationLogo tool={tool} className="size-full" />
    </span>
  );
}

/** How things stand with a tool, in a word or two. */
function statusWord(status: ToolStatus | null): string {
  if (!status) return "Checking…";
  if (!status.on) return COMING_SOON;
  if ("failed" in status) return "Couldn't check";
  if (!status.connection) return "Not connected";
  return status.connection.expired ? "Connect again" : "Connected";
}

const CHIP = {
  plain: ["border border-line-strong bg-card text-ink-2", null],
  ok: ["bg-ok-soft text-ok", "bg-ok-mark"],
  warn: ["border border-warn-line bg-warn-soft text-warn", "bg-warn-mark"],
} as const;

function StatusChip({ status, className }: { status: ToolStatus | null; className?: string }) {
  const word = statusWord(status);
  const [look, dot] = CHIP[word === "Connected" ? "ok" : word === COMING_SOON || word === "Connect again" ? "warn" : "plain"];
  return (
    <span className={cn("inline-flex h-6 items-center gap-1.5 rounded-full px-2 text-xs font-medium", look, className)}>
      {dot ? <span aria-hidden className={cn("size-1.5 rounded-full", dot)} /> : null}
      {word}
    </span>
  );
}

/** The tool and Spector, side by side, on a drawn line. Decorative. */
function Banner({ tool }: { tool: Integration }) {
  return (
    <div
      aria-hidden
      className="relative flex h-40 items-center justify-center gap-4 overflow-hidden border-b border-line bg-cta-soft bg-[linear-gradient(var(--color-cta-soft-hover)_1px,transparent_1px),linear-gradient(90deg,var(--color-cta-soft-hover)_1px,transparent_1px)] bg-size-[32px_32px] sm:h-48"
    >
      <svg viewBox="0 0 920 188" fill="none" preserveAspectRatio="xMidYMid slice" className="absolute inset-0 size-full">
        <path
          d="M0 132 C 140 132, 200 94, 330 94 M590 94 C 720 94, 780 56, 920 56"
          strokeWidth="2"
          strokeDasharray="2 7"
          strokeLinecap="round"
          className="stroke-cta-line"
        />
        <circle cx="120" cy="128" r="3" className="fill-logo-light" />
        <circle cx="800" cy="64" r="3" className="fill-logo-light" />
      </svg>
      <span className="relative size-[76px] overflow-hidden rounded-3xl shadow-float">
        <IntegrationLogo tool={tool} className="size-full" />
      </span>
      <span className="relative flex gap-1.5">
        <span className="size-1.5 rounded-full bg-logo-light" />
        <span className="size-1.5 rounded-full bg-logo-mid" />
        <span className="size-1.5 rounded-full bg-logo-base" />
      </span>
      <SpectorMark size={76} className="relative" />
    </div>
  );
}
