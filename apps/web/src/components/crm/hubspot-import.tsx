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
import { Button, buttonClass, Callout, EmptyState, Skeleton } from "../ui";
import { HubspotCheck, type Checked } from "./hubspot-check";
import { HubspotChoose } from "./hubspot-choose";
import { onlyWaiting, propertiesToRead, readyPart, startPlan, viewPlan, without, type KindView, type ReadyPart } from "./hubspot-plan";
import { counted, IMPORT_NOUN } from "./import-parts";

/*
 * Bring in from HubSpot: choose, check, bring in. The likely choices are already made, so a firm can go straight to
 * Check. The browser reads HubSpot's records once and keeps them, so what's checked is what comes in; nothing is saved
 * until Bring in, and that's taken back by Undo.
 */

type OnMatch = HubspotImportRequest["onMatch"];
type Busy = { what: "reading"; kind: HubspotKind; read: number; total: number } | { what: "checking" } | { what: "bringing" } | { what: "undoing" } | null;

const WHY = {
  off: "HubSpot can't be used here any more. Nothing was brought in.",
  not_connected: "HubSpot isn't connected any more. Connect it from Integrations on the chat box, then try again.",
  expired: "HubSpot stopped accepting the connection. Connect it again from Integrations on the chat box, then try again.",
  failed: "HubSpot stopped answering, so nothing was brought in. Try again in a moment.",
} as const;

const UPDATES = { read: readHubspotUpdates, keep: keepHubspotUpdated, look: lookAtHubspot };

const KIND_NOUN = { companies: ["company", "companies"], contacts: ["contact", "contacts"] } as const;
const and = (parts: readonly string[]) => (parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : (parts[0] ?? ""));

async function send(body: HubspotImportRequest): Promise<{ ok: true; result: HubspotResult } | { ok: false; message: string }> {
  try {
    const response = await fetch("/api/crm/imports/hubspot", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const answer = (await response.json().catch(() => null)) as { result?: HubspotResult; message?: string } | null;
    if (response.ok && answer?.result) return { ok: true, result: answer.result };
    return { ok: false, message: answer?.message ?? "That didn't work, and nothing was brought in. Try again." };
  } catch {
    return { ok: false, message: "Spector couldn't be reached. Check your connection and try again." };
  }
}

/** "388 clients and 1,744 people", from what each part made. */
function madeText(parts: readonly { object: "client" | "person"; made: number }[]): string {
  const of = (object: "client" | "person") => parts.reduce((n, p) => n + (p.object === object ? p.made : 0), 0);
  return and((["client", "person"] as const).flatMap((o) => (of(o) ? [counted(of(o), IMPORT_NOUN[o])] : [])));
}

/** "240 clients and 612 people are", those left for the next go; empty when none are. */
export function waitingText(checked: Checked | null): string {
  const parts = checked?.result.parts.map((p) => ({ object: p.object, made: p.waiting.length })) ?? [];
  const said = madeText(parts);
  return said && `${said} ${parts.reduce((n, p) => n + p.made, 0) === 1 ? "is" : "are"}`;
}

export function HubspotImport({ setup }: { setup: HubspotSetup }) {
  const router = useRouter();
  const [plan, setPlan] = useState(() => startPlan(setup));
  const [onMatch, setOnMatch] = useState<OnMatch>("fill");
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  const [checked, setChecked] = useState<Checked | null>(null);
  const [leaveOut, setLeaveOut] = useState(false);
  const [done, setDone] = useState<HubspotResult | null>(null);
  const [undone, setUndone] = useState<{ deleted: number; kept: number } | null>(null);
  // What's been read, and with which properties: going back to change a choice reads again only for what's missing.
  const have = useRef<Partial<Record<HubspotKind, { properties: ReadonlySet<string>; records: readonly HubspotRecord[] }>>>({});
  const working = useRef(false);
  const top = useRef<HTMLDivElement>(null);
  const step = done ? "done" : checked ? "check" : "choose";
  useEffect(() => {
    // Not returned: Chrome answers scrollTo with a promise, which React would take for the effect's clean-up.
    void top.current?.scrollTo({ top: 0 });
  }, [step]);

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

  async function checkThese(ready: readonly ReadyPart[]) {
    setBusy({ what: "checking" });
    const answer = await send({ account: setup.account, readFrom: setup.at, parts: ready.map((r) => r.part), onMatch, dry: true });
    if (!answer.ok) return setError(answer.message);
    setLeaveOut(false);
    setDone(null);
    setChecked({ ready, result: answer.result });
  }

  /** The ones that waited, as they were read and chosen for the first go. */
  const next = () =>
    alone(async () => {
      if (checked) await checkThese(checked.ready.flatMap((r, i) => onlyWaiting(r, checked.result.parts[i]!.waiting) ?? []));
    });

  const bringIn = () =>
    alone(async () => {
      if (!checked) return;
      setBusy({ what: "bringing" });
      // Only what the check covered: leaving a name out doesn't let in one that waits.
      const parts = checked.ready
        .map((r, i) => {
          const { waiting, adverse } = checked.result.parts[i]!;
          return without(r.part, new Set([...waiting, ...(leaveOut ? adverse.map((a) => a.n) : [])]));
        })
        .filter((p) => p.rows.length > 0);
      const answer = await send({ account: setup.account, readFrom: setup.at, parts, onMatch, dry: false });
      if (!answer.ok) return setError(answer.message);
      setDone(answer.result);
      router.refresh();
    });

  const undo = () =>
    alone(async () => {
      if (!done) return;
      setBusy({ what: "undoing" });
      let deleted = 0;
      let kept = 0;
      // People first, so no client goes while someone is still at it.
      for (const part of [...done.parts].reverse()) {
        if (!part.run) continue;
        const answer = await undoImport(part.run);
        if (!answer.ok) return setError(answer.message);
        deleted += answer.undone.deleted;
        kept += answer.undone.kept.length;
      }
      setUndone({ deleted, kept });
      router.refresh();
    });

  if (!setup.looks.companies.total && !setup.looks.contacts.total) {
    return <EmptyState title="Nothing to bring in">Your HubSpot has no companies or contacts yet.</EmptyState>;
  }

  const flagged = checked?.result.parts.map((p) => p.adverse.length) ?? [];
  const toMake = checked?.result.parts.map((p, i) => ({ object: p.object, made: p.counts.created - (leaveOut ? flagged[i]! : 0) })) ?? [];
  const toFill = checked?.result.parts.reduce((n, p) => n + p.counts.updated, 0) ?? 0;
  const made = madeText(toMake);
  const waiting = waitingText(checked);
  const fills = toFill ? `${onMatch === "fill" ? "fill in" : "update"} ${toFill.toLocaleString("en-US")}` : "";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div ref={top} className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 pt-4 pb-10 md:px-6">
          {error ? <Callout tone="danger">{error}</Callout> : null}
          {done ? (
            <>
              <Done result={done} undone={undone} waiting={waiting} />
              {setup.account && !undone ? <KeepUpToDateSwitch tool="HubSpot" updates={UPDATES} connected className="flex flex-col gap-2" /> : null}
            </>
          ) : checked ? (
            <HubspotCheck checked={checked} waiting={waiting} onMatch={onMatch} leaveOut={leaveOut} onLeaveOut={setLeaveOut} />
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
              <Button variant="ghost" onClick={() => setChecked(null)} disabled={busy !== null}>
                Back
              </Button>
              <Button variant="primary" className="max-sm:flex-1" onClick={() => void bringIn()} disabled={!made && !fills} loading={busy !== null}>
                {made ? `Bring in ${made}${fills ? `, ${fills}` : ""}` : fills ? `${fills[0]!.toUpperCase()}${fills.slice(1)} ${toFill === 1 ? "record" : "records"}` : "Nothing to bring in"}
              </Button>
            </>
          ) : (
            <>
              {done?.parts.some((p) => p.run) && !undone ? (
                <Button variant="ghost" onClick={() => void undo()} loading={busy !== null}>
                  Undo
                </Button>
              ) : null}
              <Link href="/clients/imports" className={buttonClass(waiting && !undone ? "ghost" : "secondary")}>
                Import history
              </Link>
              <Link href="/clients" className={buttonClass(waiting && !undone ? "secondary" : "primary")}>
                See clients
              </Link>
              {waiting && !undone ? (
                <Button variant="primary" className="max-sm:w-full" onClick={() => void next()} loading={busy !== null}>
                  Check the next ones
                </Button>
              ) : null}
            </>
          )}
        </div>
      </footer>
    </div>
  );
}

function Progress({ busy }: { busy: NonNullable<Busy> }) {
  if (busy.what !== "reading") {
    return { checking: "Checking them against what's in Spector…", bringing: "Bringing them in. Keep this page open until it's done.", undoing: "Taking them back…" }[busy.what];
  }
  const { read, total, kind } = busy;
  return (
    <span className="flex flex-col gap-1.5">
      <span className="tabular-nums">
        Reading {kind} from HubSpot: {Math.min(read, total).toLocaleString("en-US")} of {total.toLocaleString("en-US")}
      </span>
      <span aria-hidden className="h-1 w-full max-w-60 overflow-hidden rounded-full bg-surface-strong">
        <span className="block h-full rounded-full bg-cta transition-[width] duration-[var(--dur-slow)]" style={{ width: `${total ? Math.min(100, (read / total) * 100) : 0}%` }} />
      </span>
    </span>
  );
}

function Done({ result, undone, waiting }: { result: HubspotResult; undone: { deleted: number; kept: number } | null; waiting: string }) {
  const made = madeText(result.parts.map((p) => ({ object: p.object, made: p.counts.created })));
  const updated = result.parts.reduce((n, p) => n + p.counts.updated, 0);
  const joined = result.parts.reduce((n, p) => n + p.joined, 0);
  const properties = [...new Set(result.parts.flatMap((p) => p.properties))];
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
    <Callout tone="ok" title={made ? `Brought in ${made} from HubSpot` : `Updated ${counted(updated, ["record", "records"])} from HubSpot`}>
      <ul className="flex flex-col gap-1">
        {made && updated ? <li>{counted(updated, ["record", "records"])} already in Spector {updated === 1 ? "was" : "were"} updated.</li> : null}
        {joined ? <li>{counted(joined, IMPORT_NOUN.person)} {joined === 1 ? "is" : "are"} at their client.</li> : null}
        {properties.length ? <li>New properties: {and(properties)}.</li> : null}
        {waiting ? <li>{waiting} still to come.</li> : null}
        <li>Import history keeps {result.parts.length === 2 ? "both lists, and can undo them" : "the list, and can undo it"} later too.</li>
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

