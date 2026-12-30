"use client";

import type { HubspotKind, HubspotRecord } from "@spector/core";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { undoImport } from "@/app/(paper)/(app)/clients/import-actions";
import { readFromHubspot } from "@/lib/integrations/hubspot-actions";
import { keepHubspotUpdated, lookAtHubspot, readHubspotUpdates } from "@/lib/integrations/updates-actions";
import type { HubspotImportRequest, HubspotResult } from "@/server/crm/hubspot-import";
import type { HubspotSetup } from "@/server/crm/hubspot-setup";
import { KeepUpToDateSwitch } from "../integrations/keep-up-to-date";
import { Button, buttonClass, Callout, Dialog, EmptyState, Skeleton } from "../ui";
import { HubspotCheck, type Checked } from "./hubspot-check";
import { HubspotChoose } from "./hubspot-choose";
import { leftAfter, nextGo, propertiesToRead, readyPart, rowsIn, startPlan, viewPlan, without, type KindView, type ReadyPart } from "./hubspot-plan";
import { counted, IMPORT_NOUN } from "./import-parts";

/*
 * Bring in from HubSpot: choose, check, bring in. The likely choices are already made, so a firm can go straight to
 * Check. The browser reads HubSpot's records once and keeps them, so what's checked is what comes in; nothing is saved
 * until Bring in, and that's taken back by Undo. More than one go holds come in one go after another while the page is
 * open. Each is an import of its own, so if it's closed part way, what's in is whole, and another Check finds the rest.
 */

type OnMatch = HubspotImportRequest["onMatch"];
type Busy = { what: "reading"; kind: HubspotKind; read: number; total: number } | { what: "checking" } | { what: "bringing" | "undoing"; read: number; total: number; more: boolean } | null;

const WHY = {
  off: "HubSpot can't be used here any more. Nothing was brought in.",
  not_connected: "HubSpot isn't connected any more. Connect it from Integrations on the chat box, then try again.",
  expired: "HubSpot stopped accepting the connection. Connect it again from Integrations on the chat box, then try again.",
  failed: "HubSpot stopped answering, so nothing was brought in. Try again in a moment.",
} as const;

const UPDATES = { read: readHubspotUpdates, keep: keepHubspotUpdated, look: lookAtHubspot };

const KIND_NOUN = { companies: ["company", "companies"], contacts: ["contact", "contacts"] } as const;
const and = (parts: readonly string[]) => (parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : (parts[0] ?? ""));

/** No answer of Spector's own: it may have been saved all the same. Undo here takes back only what this page heard of. */
const UNSURE =
  "Spector didn't hear back, so it can't tell whether the last ones sent came in. Look in Import history in a few minutes. If they're there, undo them there, because Undo on this page doesn't cover them. You can also try again: nobody comes in twice.";

async function send(body: HubspotImportRequest): Promise<{ ok: true; result: HubspotResult } | { ok: false; message: string }> {
  try {
    const response = await fetch("/api/crm/imports/hubspot", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const answer = (await response.json().catch(() => null)) as { result?: HubspotResult; message?: string } | null;
    if (response.ok && answer?.result) return { ok: true, result: answer.result };
    // Without words of Spector's own, something on the way gave up waiting, and the import may have gone on.
    return { ok: false, message: answer?.message ?? (body.dry ? "The check didn't finish. Nothing was brought in. Try again." : UNSURE) };
  } catch {
    return { ok: false, message: body.dry ? "Spector couldn't be reached. Check your connection and try again." : UNSURE };
  }
}

/** "388 clients and 1,744 people", from what each part made. */
function madeText(parts: readonly { object: "client" | "person"; made: number }[]): string {
  const of = (object: "client" | "person") => parts.reduce((n, p) => n + (p.object === object ? p.made : 0), 0);
  return and((["client", "person"] as const).flatMap((o) => (of(o) ? [counted(of(o), IMPORT_NOUN[o])] : [])));
}

/** "4,120 companies and 612 contacts", those still to come in; empty when none are. */
const leftText = (left: readonly ReadyPart[]) => and(left.map((r) => counted(r.part.rows.length, KIND_NOUN[r.part.from])));

/** What has come in so far, go by go, and what hasn't. */
interface Brought {
  results: readonly HubspotResult[];
  left: readonly ReadyPart[];
}

export function HubspotImport({ setup: given }: { setup: HubspotSetup }) {
  const router = useRouter();
  // As it was when the page opened. Refreshing after a go reads it again, and the rest would then say they were read later
  // than they were: a change in between would never come in.
  const [setup] = useState(given);
  const [plan, setPlan] = useState(() => startPlan(setup));
  const [onMatch, setOnMatch] = useState<OnMatch>("fill");
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [checked, setChecked] = useState<Checked | null>(null);
  const [leaveOut, setLeaveOut] = useState(false);
  const [done, setDone] = useState<Brought | null>(null);
  const [stopping, setStopping] = useState(false);
  const [leaving, setLeaving] = useState<string | null>(null);
  const [undone, setUndone] = useState<{ deleted: number; kept: number } | null>(null);
  // What's been read, and with which properties: going back to change a choice reads again only for what's missing.
  const have = useRef<Partial<Record<HubspotKind, { properties: ReadonlySet<string>; records: readonly HubspotRecord[] }>>>({});
  const working = useRef(false);
  const stop = useRef(false);
  // What Undo has taken back, list by list: pressed again after one couldn't be, it goes on from there.
  const taken = useRef(new Map<string, { deleted: number; kept: number }>());
  const top = useRef<HTMLDivElement>(null);
  const step = checked ? "check" : done ? "done" : "choose";
  useEffect(() => {
    // Not returned: Chrome answers scrollTo with a promise, which React would take for the effect's clean-up.
    void top.current?.scrollTo({ top: 0 });
  }, [step]);
  // Leaving part way leaves the rest behind, so it asks first: the browser when the page is closed, and Spector when it's a
  // link of its own. However they go, the go on its way is the last.
  const bringing = busy?.what === "bringing";
  const saving = bringing || busy?.what === "undoing";
  useEffect(() => {
    stop.current = false;
    return () => {
      stop.current = true;
    };
  }, []);
  useEffect(() => {
    if (!bringing) return;
    const click = (event: MouseEvent) => {
      const to = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!to || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if ((to.target && to.target !== "_self") || to.origin !== window.location.origin) return;
      // To a place on this page.
      if (to.hash && to.pathname === window.location.pathname && to.search === window.location.search) return;
      event.preventDefault();
      setLeaving(`${to.pathname}${to.search}${to.hash}`);
    };
    // Before the link hears of it.
    window.addEventListener("click", click, true);
    return () => window.removeEventListener("click", click, true);
  }, [bringing]);
  useEffect(() => {
    if (!saving) return;
    const ask = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [saving]);

  const views = viewPlan(setup, plan);
  const included = [views.companies, views.contacts].filter((v) => v.on);
  const problem = included.map((v) => v.problem).find(Boolean) ?? null;

  /** Runs one thing at a time: a second press before the first is answered does nothing. */
  const alone = async (work: () => Promise<void>) => {
    if (working.current) return;
    working.current = true;
    setError(null);
    try {
      await work();
    } catch {
      setError("Spector couldn't be reached. Check your connection and try again.");
    } finally {
      working.current = false;
      stop.current = false;
      setStopping(false);
      setLeaving(null);
      setBusy(null);
    }
  };

  async function read(view: KindView): Promise<readonly HubspotRecord[] | null> {
    const properties = propertiesToRead(view);
    const kept = have.current[view.kind];
    if (kept && properties.every((p) => kept.properties.has(p))) return kept.records;
    const total = setup.looks[view.kind].total;
    const records: HubspotRecord[] = [];
    let after: string | null = null;
    do {
      setBusy({ what: "reading", kind: view.kind, read: records.length, total });
      const answer: Awaited<ReturnType<typeof readFromHubspot>> = await readFromHubspot({ kind: view.kind, properties, after });
      if (!answer.ok) {
        setError(WHY[answer.why]);
        return null;
      }
      records.push(...answer.records);
      after = answer.next;
    } while (after);
    have.current[view.kind] = { properties: new Set(properties), records };
    return records;
  }

  const check = () =>
    alone(async () => {
      const ready: ReadyPart[] = [];
      for (const view of included) {
        const records = await read(view);
        if (!records) return;
        const part = readyPart(setup, plan[view.kind], view, records);
        if (part) ready.push(part);
      }
      if (!ready.length) return setError("There's nothing to bring in from the stages you chose.");
      await checkThese(ready);
    });

  async function checkThese(left: readonly ReadyPart[]) {
    setBusy({ what: "checking" });
    const ready = nextGo(left);
    const answer = await send({ account: setup.account, readFrom: setup.at, parts: ready.map((r) => r.part), onMatch, dry: true });
    if (!answer.ok) return setError(answer.message);
    setLeaveOut(false);
    setChecked({ ready, result: answer.result, left: leftAfter(left, ready, answer.result) });
  }

  /** What was checked, then the rest. */
  const bringIn = () =>
    alone(async () => {
      if (!checked) return;
      // Only what the check covered: leaving a name out doesn't let in one that waits.
      const parts = checked.ready
        .map((r, i) => {
          const { waiting, adverse } = checked.result.parts[i]!;
          return without(r.part, new Set([...waiting, ...(leaveOut ? adverse.map((a) => a.n) : [])]));
        })
        .filter((p) => p.rows.length > 0);
      const here = parts.reduce((n, p) => n + p.rows.length, 0);
      const results = [...(done?.results ?? [])];
      if (parts.length) {
        setBusy({ what: "bringing", read: 0, total: here + rowsIn(checked.left), more: checked.left.length > 0 });
        const answer = await send({ account: setup.account, readFrom: setup.at, parts, onMatch, dry: false });
        if (!answer.ok) return setError(answer.message);
        results.push(answer.result);
      }
      await goOn(results, checked.left, here);
    });

  /** One go after another until they're all in, they press Stop, one fails, or there's a name to ask about. */
  async function goOn(results: readonly HubspotResult[], from: readonly ReadyPart[], before = 0) {
    const total = before + rowsIn(from);
    let left = from;
    while (left.length && !stop.current) {
      setBusy({ what: "bringing", read: total - rowsIn(left), total, more: true });
      const ready = nextGo(left);
      const answer = await send({ account: setup.account, readFrom: setup.at, parts: ready.map((r) => r.part), onMatch, dry: false, onward: true });
      if (!answer.ok) {
        setError(answer.message);
        break;
      }
      const then = leftAfter(left, ready, answer.result);
      if (!answer.result.saved) {
        setDone({ results, left });
        setLeaveOut(false);
        setChecked({ ready, result: answer.result, left: then });
        router.refresh();
        return;
      }
      results = [...results, answer.result];
      if (rowsIn(then) === rowsIn(left)) break;
      left = then;
    }
    setDone({ results, left });
    setChecked(null);
    router.refresh();
  }

  const undo = () =>
    alone(async () => {
      if (!done) return;
      // The last go first, and people first in each, so no client goes while someone is still at it. Each list goes back
      // whole or not at all.
      const lists = done.results.flatMap((r) => r.parts).filter((p) => p.run).reverse();
      const size = (of: typeof lists) => of.reduce((n, p) => n + p.counts.created + p.counts.updated, 0);
      const back = () => size(lists.filter((p) => taken.current.has(p.run!)));
      for (const part of lists) {
        if (taken.current.has(part.run!)) continue;
        setBusy({ what: "undoing", read: back(), total: size(lists), more: lists.length > 1 });
        // One whose answer was lost, or that somebody undid in Import history, says what was taken back then.
        const answer: Awaited<ReturnType<typeof undoImport>> = await undoImport(part.run!).catch(() => ({ ok: false, message: "Spector didn't hear back. Try again." }));
        if (!answer.ok && !answer.undone) return setError(back() ? `${answer.message} ${back().toLocaleString("en-US")} of ${counted(size(lists), ["record", "records"])} are taken back so far. Undo goes on with the rest.` : answer.message);
        const undone = answer.undone!;
        taken.current.set(part.run!, { deleted: undone.deleted, kept: undone.kept.length });
      }
      const all = [...taken.current.values()];
      setUndone({ deleted: all.reduce((n, t) => n + t.deleted, 0), kept: all.reduce((n, t) => n + t.kept, 0) });
      router.refresh();
    });

  if (!setup.looks.companies.total && !setup.looks.contacts.total) {
    return <EmptyState title="Nothing to bring in">Your HubSpot has no companies or contacts yet.</EmptyState>;
  }

  const flagged = checked?.result.parts.map((p) => p.adverse.length) ?? [];
  const toMake = checked?.result.parts.map((p, i) => ({ object: p.object, made: p.counts.created - (leaveOut ? flagged[i]! : 0) })) ?? [];
  const toFill = checked?.result.parts.reduce((n, p) => n + p.counts.updated, 0) ?? 0;
  const made = madeText(toMake);
  const cameIn = done?.results.flatMap((r) => r.parts).filter((p) => p.run) ?? [];
  const onlyPeople = cameIn.length > 0 && cameIn.every((p) => p.object === "person");
  const fills = toFill ? `${onMatch === "fill" ? "fill in" : "update"} ${toFill.toLocaleString("en-US")}` : "";
  const [rest, still] = [checked ? leftText(checked.left) : "", done ? leftText(done.left) : ""];
  const bring = rest
    ? done
      ? "Bring these in and go on"
      : "Bring them all in"
    : made
      ? `Bring in ${made}${fills ? `, ${fills}` : ""}`
      : fills
        ? `${fills[0]!.toUpperCase()}${fills.slice(1)} ${toFill === 1 ? "record" : "records"}`
        : "Nothing to bring in";

  const stopButton =
    busy?.what === "bringing" && busy.more ? (
      <Button
        variant="ghost"
        disabled={stopping}
        onClick={() => {
          stop.current = true;
          setStopping(true);
        }}
      >
        {stopping ? "Stopping after these" : "Stop"}
      </Button>
    ) : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div ref={top} className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 pt-4 pb-10 md:px-6">
          {error ? <Callout tone="danger">{error}</Callout> : null}
          {checked ? (
            <HubspotCheck checked={checked} rest={rest} stopped={done !== null} onMatch={onMatch} leaveOut={leaveOut} onLeaveOut={setLeaveOut} />
          ) : done ? (
            <>
              <Done parts={done.results.flatMap((r) => r.parts)} undone={undone} still={still} />
              {setup.account && !undone ? <KeepUpToDateSwitch tool="HubSpot" updates={UPDATES} connected className="flex flex-col gap-2" /> : null}
            </>
          ) : (
            <HubspotChoose setup={setup} plan={plan} views={views} onPlan={setPlan} onMatch={onMatch} onOnMatch={(v) => setOnMatch(v as OnMatch)} disabled={busy !== null} />
          )}
        </div>
      </div>
      <footer className="shrink-0 border-t border-line bg-paper px-4 py-3 md:px-6">
        <div className="mx-auto flex w-full max-w-3xl flex-wrap items-center gap-x-3 gap-y-2">
          <div role="status" className="min-w-0 flex-1 basis-60 text-sm text-ink-2 max-sm:basis-full">
            {busy ? <Progress busy={busy} /> : step === "choose" ? problem ? <span className="text-warn">{problem}</span> : "Nothing is saved until you've seen the check." : null}
          </div>
          {step === "choose" ? (
            <Button variant="primary" className="max-sm:w-full" onClick={() => void check()} disabled={problem !== null || !included.length} loading={busy !== null}>
              {included.length ? `Check ${and(included.map((v) => counted(v.count, KIND_NOUN[v.kind])))}` : "Nothing chosen"}
            </Button>
          ) : step === "check" ? (
            <>
              {stopButton ?? (
                <Button variant="ghost" onClick={() => setChecked(null)} disabled={busy !== null}>
                  {done ? "Stop here" : "Back"}
                </Button>
              )}
              <Button variant="primary" className="max-sm:flex-1" onClick={() => void bringIn()} disabled={!made && !fills && !rest} loading={busy !== null}>
                {bring}
              </Button>
            </>
          ) : (
            <>
              {stopButton}
              {done?.results.some((r) => r.parts.some((p) => p.run)) && !undone && busy?.what !== "bringing" ? (
                <Button variant="ghost" onClick={() => void undo()} loading={busy !== null}>
                  Undo
                </Button>
              ) : null}
              <Link href="/clients/imports" className={buttonClass(still && !undone ? "ghost" : "secondary")}>
                Import history
              </Link>
              <Link href={onlyPeople ? "/clients/people" : "/clients"} className={buttonClass(still && !undone ? "secondary" : "primary")}>
                {onlyPeople ? "See people" : "See clients"}
              </Link>
              {still && !undone ? (
                <Button variant="primary" className="max-sm:w-full" onClick={() => void alone(() => goOn(done!.results, done!.left))} loading={busy !== null}>
                  Bring in the rest
                </Button>
              ) : null}
            </>
          )}
        </div>
      </footer>
      <Dialog
        open={leaving !== null}
        onOpenChange={(open) => (open ? null : setLeaving(null))}
        title="Leave while they're coming in?"
        description={`The ones on their way still come in.${busy?.what === "bringing" && busy.more ? " The rest wait until you open this page again." : ""}`}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                stop.current = true;
                setStopping(true);
                setLeaving(null);
                router.push(leaving!);
              }}
            >
              Leave
            </Button>
            <Button variant="primary" onClick={() => setLeaving(null)}>
              Stay
            </Button>
          </>
        }
      />
    </div>
  );
}

function Progress({ busy }: { busy: NonNullable<Busy> }) {
  if (busy.what === "checking") return "Checking them against what's in Spector…";
  if (busy.what === "undoing" && !busy.more) return "Taking them back…";
  if (busy.what === "bringing" && !busy.more) return "Bringing them in. Keep this page open until it's done.";
  const { read, total } = busy;
  const far = `${Math.min(read, total).toLocaleString("en-US")} of ${total.toLocaleString("en-US")}`;
  return (
    <span className="flex flex-col gap-1.5">
      <span className="tabular-nums">{busy.what === "reading" ? `Reading ${busy.kind} from HubSpot: ${far}` : `${busy.what === "undoing" ? "Taking them back" : "Bringing them in"}: ${far}. Keep this page open until it's done.`}</span>
      <span aria-hidden className="h-1 w-full max-w-60 overflow-hidden rounded-full bg-surface-strong">
        <span className="block h-full rounded-full bg-cta transition-[width] duration-[var(--dur-slow)]" style={{ width: `${total ? Math.min(100, (read / total) * 100) : 0}%` }} />
      </span>
    </span>
  );
}

function Done({ parts, undone, still }: { parts: HubspotResult["parts"]; undone: { deleted: number; kept: number } | null; still: string }) {
  const made = madeText(parts.map((p) => ({ object: p.object, made: p.counts.created })));
  const updated = parts.reduce((n, p) => n + p.counts.updated, 0);
  const joined = parts.reduce((n, p) => n + p.joined, 0);
  const properties = [...new Set(parts.flatMap((p) => p.properties))];
  const lists = parts.filter((p) => p.run).length;
  if (undone) {
    return (
      <Callout tone="ok" title="Taken back">
        {counted(undone.deleted, ["record", "records"])} went to Recently deleted, and what was filled in is as it was.
        {undone.kept ? ` ${counted(undone.kept, ["record", "records"])} stayed, because someone has used or changed ${undone.kept === 1 ? "it" : "them"} since.` : ""}
        {properties.length ? ` The new ${properties.length === 1 ? "property stays" : "properties stay"}, empty. An owner or admin can archive ${properties.length === 1 ? "it" : "them"} in Settings, Properties.` : ""}
      </Callout>
    );
  }
  return (
    <Callout tone="ok" title={made ? `Brought in ${made} from HubSpot` : updated ? `Updated ${counted(updated, ["record", "records"])} from HubSpot` : "Nothing new came in from HubSpot"}>
      <ul className="flex flex-col gap-1">
        {made && updated ? <li>{counted(updated, ["record", "records"])} already in Spector {updated === 1 ? "was" : "were"} updated.</li> : null}
        {joined ? <li>{counted(joined, IMPORT_NOUN.person)} {joined === 1 ? "is" : "are"} at their client.</li> : null}
        {properties.length ? <li>New properties: {and(properties)}.</li> : null}
        {still ? <li>Still to come: {still}.</li> : null}
        {lists ? <li>Import history keeps {lists > 2 ? `all ${lists} lists, and can undo them` : lists === 2 ? "both lists, and can undo them" : "the list, and can undo it"} later too.</li> : null}
      </ul>
    </Callout>
  );
}

export function HubspotImportSkeleton() {
  return (
    <div role="status" className="mx-auto flex w-full max-w-3xl flex-col gap-3 px-4 pt-4 md:px-6">
      <p className="text-sm text-muted">Looking at what your HubSpot has…</p>
      {Array.from({ length: 6 }, (_, i) => (
        <Skeleton key={i} className="h-12 w-full" />
      ))}
    </div>
  );
}

