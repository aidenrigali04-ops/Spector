"use client";

import type { Channel, ClientInstruction, CounselNoteKind, Instruction, Negotiation, OfferEvent, OfferKind, OfferSide } from "@spector/db";
import { useCallback, useEffect, useState } from "react";
import {
  addCounselNote,
  confirmInstruction,
  listMatterNegotiations,
  logEntry,
  newNegotiation,
  type Done,
} from "@/app/(paper)/(app)/matters/[id]/negotiations/actions";
import { cn } from "@/lib/cn";
import { Badge, Button, Callout, EmptyState, Field, Input, Segmented, Select, Skeleton, Textarea } from "../ui";
import { amount, CHANNEL, DECISION, INSTRUCTION, localToIso, NOTE_KIND, nowLocal, OFFER_KIND, parseAmount, termsLine, timelineCsv } from "./offers-copy";

type Act = (fn: () => Promise<Done>, done?: string) => Promise<boolean>;
type Ctx = { readOnly: boolean; canDecide: boolean; timeZone: string; act: Act };

const KINDS = Object.keys(OFFER_KIND) as OfferKind[];
const CHANNELS = Object.keys(CHANNEL) as Channel[];
const INSTRUCTIONS = Object.keys(INSTRUCTION) as Instruction[];

/**
 * A matter's negotiations (O: firm operations, slice 3): each a versioned timeline of offers, counteroffers, amended
 * expiries and withdrawals, the client's instructions, and (for counsel only) counsel's assessment and advice.
 * Anyone on the matter can log an offer; only an attorney confirms the client's instruction. Nothing here sends
 * anything or communicates an acceptance.
 */
export function MatterNegotiations({ matterId, readOnly, canDecide, timeZone }: { matterId: string; readOnly: boolean; canDecide: boolean; timeZone: string }) {
  const [list, setList] = useState<Negotiation[] | null | "error">(null);
  const [opening, setOpening] = useState(false);
  const [notice, setNotice] = useState<{ tone: "ok" | "danger"; text: string } | null>(null);

  const refresh = useCallback(async () => setList((await listMatterNegotiations(matterId)) ?? "error"), [matterId]);
  useEffect(() => {
    let live = true;
    void listMatterNegotiations(matterId).then((l) => {
      if (live) setList(l ?? "error");
    });
    return () => {
      live = false;
    };
  }, [matterId]);

  const act: Act = async (fn, done) => {
    const result = await fn();
    if (!result.ok) {
      setNotice({ tone: "danger", text: result.message });
      return false;
    }
    setNotice(done ? { tone: "ok", text: done } : null);
    await refresh();
    return true;
  };

  if (list === null)
    return (
      <div className="flex flex-col gap-2" aria-busy="true" aria-label="Loading negotiations">
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-8 w-full" />
      </div>
    );
  if (list === "error")
    return <Callout tone="danger" title="Negotiations couldn't be loaded." action={<Button size="sm" onClick={() => void refresh()}>Try again</Button>} />;

  const ctx: Ctx = { readOnly, canDecide, timeZone, act };
  return (
    <section aria-label="Negotiations" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-3">Log what each side offered and what the client decided. Nothing here is sent to anyone.</p>
        {readOnly || opening ? null : (
          <Button size="sm" onClick={() => setOpening(true)}>
            New negotiation
          </Button>
        )}
      </div>
      {notice ? (
        <p role="status" className={cn("text-sm", notice.tone === "danger" ? "text-danger" : "text-ink-2")}>
          {notice.text}
        </p>
      ) : null}
      {opening ? <OpenForm matterId={matterId} act={act} onClose={() => setOpening(false)} /> : null}
      {list.length === 0 ? (
        <EmptyState title="No negotiations yet">
          {readOnly ? "This matter has no negotiations." : "Start one for each offer exchange, such as a settlement with the other side."}
        </EmptyState>
      ) : (
        list.map((n) => <NegotiationCard key={n.id} n={n} ctx={ctx} />)
      )}
    </section>
  );
}

function OpenForm({ matterId, act, onClose }: { matterId: string; act: Act; onClose: () => void }) {
  const [title, setTitle] = useState("");
  const [party, setParty] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      aria-label="New negotiation"
      className="flex flex-col gap-3 rounded-lg border border-line p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const ok = await act(() => newNegotiation(matterId, { title, counterparty: party || null }), `${title.trim()} started.`);
        setBusy(false);
        if (ok) onClose();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Title">{(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} required />}</Field>
        <Field label="Other side" optional>
          {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} value={party} maxLength={200} onChange={(e) => setParty(e.target.value)} />}
        </Field>
      </div>
      <div className="flex gap-2">
        <Button type="submit" size="sm" variant="primary" disabled={busy || !title.trim()}>
          Start negotiation
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function when(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short", timeZone }).format(new Date(iso));
}

function download(name: string, csv: string) {
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

type Panel = { kind: "entry"; corrects?: OfferEvent } | { kind: "instruction"; corrects?: ClientInstruction } | { kind: "note" } | null;

function NegotiationCard({ n, ctx }: { n: Negotiation; ctx: Ctx }) {
  const [panel, setPanel] = useState<Panel>(null);
  const decision = DECISION[n.decision];
  const latest = n.latestRevision ?? 0;
  return (
    <article aria-label={n.title} className="flex flex-col gap-3 rounded-lg border border-line p-4">
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold text-ink">{n.title}</h3>
          {n.counterparty ? <p className="text-sm text-ink-3">With {n.counterparty}</p> : null}
        </div>
        <Badge tone={decision.tone}>{decision.label}</Badge>
      </header>

      {n.events.length === 0 ? (
        <p className="text-sm text-ink-3">No entries yet.</p>
      ) : (
        <ol aria-label="Timeline" className="flex flex-col gap-2">
          {n.events.map((e) => (
            <li key={e.id} className={cn("rounded-md border border-line px-3 py-2 text-sm", e.correctedByRevision !== null && "opacity-60")}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className={cn("font-medium text-ink", e.correctedByRevision !== null && "line-through")}>
                  Revision {e.revision}: {OFFER_KIND[e.kind]} from {e.madeBy === "ours" ? "our side" : (n.counterparty ?? "the other side")}
                </span>
                <span className="text-ink-3">
                  {e.loggedByName || "Someone"}, {when(e.loggedAt, ctx.timeZone)}
                </span>
              </div>
              {termsLine(e) ? <p className="text-ink-2">{termsLine(e)}</p> : null}
              {e.expiresAt ? <p className="text-ink-2">Expires {when(e.expiresAt, ctx.timeZone)}</p> : null}
              <p className="text-ink-3">Source: {e.source}</p>
              {e.correctsRevision !== null ? <p className="text-ink-3">Corrects revision {e.correctsRevision}{e.note ? `: ${e.note}` : ""}</p> : null}
              {e.correctedByRevision !== null ? <p className="text-ink-3">Corrected in revision {e.correctedByRevision}</p> : null}
              {!ctx.readOnly && e.correctedByRevision === null ? (
                <Button size="sm" variant="ghost" className="mt-1" onClick={() => setPanel({ kind: "entry", corrects: e })}>
                  Correct revision {e.revision}
                </Button>
              ) : null}
            </li>
          ))}
        </ol>
      )}

      <section aria-label="Client's instructions" className="flex flex-col gap-1">
        <h4 className="text-sm font-semibold text-ink">Client&apos;s instructions</h4>
        {n.instructions.length === 0 ? (
          <p className="text-sm text-ink-3">No instruction from the client yet.</p>
        ) : (
          <ul className="flex flex-col gap-1">
            {n.instructions.map((c) => (
              <li key={c.id} className={cn("text-sm text-ink-2", c.corrected && "line-through opacity-60")}>
                <span className="font-medium text-ink">{INSTRUCTION[c.instruction]}</span>
                {c.counterCents !== null ? ` at ${amount(c.counterCents)}` : ""} on revision {c.answersRevision}: {c.speaker}, {CHANNEL[c.channel].toLowerCase()},{" "}
                {when(c.givenAt, ctx.timeZone)}. Confirmed by {c.recordedByName || "an attorney"}.{c.detail ? ` ${c.detail}` : ""}
                {ctx.canDecide && !ctx.readOnly && !c.corrected ? (
                  <Button size="sm" variant="ghost" className="ml-1" onClick={() => setPanel({ kind: "instruction", corrects: c })}>
                    Correct
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      {ctx.canDecide ? (
        <section aria-label="Counsel only" className="flex flex-col gap-1 rounded-md bg-surface-2 px-3 py-2">
          <h4 className="text-sm font-semibold text-ink">Counsel only</h4>
          <p className="text-xs text-ink-3">Only attorneys on this matter see this. It is never shown as the client&apos;s instruction and never exported.</p>
          {n.counselNotes.length === 0 ? (
            <p className="text-sm text-ink-3">No assessment or advice yet.</p>
          ) : (
            <ul className="flex flex-col gap-1">
              {n.counselNotes.map((o) => (
                <li key={o.id} className="text-sm text-ink-2">
                  <span className="font-medium text-ink">{NOTE_KIND[o.kind]}</span> on revision {o.againstRevision}
                  {o.lowCents !== null || o.highCents !== null ? ` (range ${amount(o.lowCents)} to ${amount(o.highCents)})` : ""}: {o.body}
                  <span className="text-ink-3">
                    {" "}
                    {o.recordedByName}, {when(o.recordedAt, ctx.timeZone)}
                    {o.givenAt && o.channel ? `; given ${CHANNEL[o.channel].toLowerCase()} ${when(o.givenAt, ctx.timeZone)}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {!ctx.readOnly ? (
          <Button size="sm" onClick={() => setPanel({ kind: "entry" })}>
            Log an entry
          </Button>
        ) : null}
        {!ctx.readOnly && ctx.canDecide && latest > 0 ? (
          <>
            <Button size="sm" onClick={() => setPanel({ kind: "instruction" })}>
              Record the client&apos;s instruction
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setPanel({ kind: "note" })}>
              Add assessment or advice
            </Button>
          </>
        ) : null}
        {n.events.length > 0 ? (
          <Button size="sm" variant="ghost" onClick={() => download(`${n.title.replace(/[^\w-]+/g, "-")}-timeline.csv`, timelineCsv(n))}>
            Export timeline
          </Button>
        ) : null}
      </div>

      {panel?.kind === "entry" ? <EntryForm n={n} corrects={panel.corrects} act={ctx.act} onClose={() => setPanel(null)} /> : null}
      {panel?.kind === "instruction" ? <InstructionForm n={n} corrects={panel.corrects} act={ctx.act} onClose={() => setPanel(null)} /> : null}
      {panel?.kind === "note" ? <NoteForm n={n} act={ctx.act} onClose={() => setPanel(null)} /> : null}
    </article>
  );
}

function EntryForm({ n, corrects, act, onClose }: { n: Negotiation; corrects?: OfferEvent; act: Act; onClose: () => void }) {
  const [kind, setKind] = useState<OfferKind>(corrects?.kind ?? (n.events.length ? "counteroffer" : "offer"));
  const [madeBy, setMadeBy] = useState<OfferSide>(corrects?.madeBy ?? "theirs");
  const [amt, setAmt] = useState(corrects?.amountCents != null ? (corrects.amountCents / 100).toFixed(2) : "");
  const [pay, setPay] = useState(corrects?.paymentTerms ?? "");
  const [cond, setCond] = useState(corrects?.conditions ?? "");
  const [other, setOther] = useState(corrects?.otherTerms ?? "");
  const [expires, setExpires] = useState("");
  const [source, setSource] = useState(corrects?.source ?? "");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const cents = parseAmount(amt);
  const terms = kind === "offer" || kind === "counteroffer";
  return (
    <form
      aria-label={corrects ? `Correct revision ${corrects.revision}` : "Log an entry"}
      className="flex flex-col gap-3 rounded-lg border border-line p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (cents === false) return;
        setBusy(true);
        const ok = await act(
          () =>
            logEntry(n.id, {
              kind,
              madeBy,
              amountCents: terms ? cents : null,
              paymentTerms: terms ? pay || null : null,
              conditions: terms ? cond || null : null,
              otherTerms: terms ? other || null : null,
              expiresAt: localToIso(expires),
              source,
              note: note || null,
              correctsId: corrects?.id ?? null,
            }),
          corrects ? `Revision ${corrects.revision} corrected.` : `${OFFER_KIND[kind]} logged.`,
        );
        setBusy(false);
        if (ok) onClose();
      }}
    >
      {corrects ? <p className="text-sm text-ink-2">The correction is a new revision. Revision {corrects.revision} stays on the timeline as it was.</p> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="What happened">
          {({ id }) => <Select id={id} value={kind} onValueChange={(v) => setKind(v as OfferKind)} options={KINDS.map((k) => ({ value: k, label: OFFER_KIND[k] }))} />}
        </Field>
        <Segmented
          aria-label="Made by"
          size="sm"
          value={madeBy}
          onValueChange={setMadeBy}
          options={[
            { value: "theirs", label: "Other side" },
            { value: "ours", label: "Our side" },
          ]}
        />
        {terms ? (
          <>
            <Field label="Amount" optional error={cents === false ? "Enter an amount such as 250000 or 250,000.50." : undefined}>
              {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} />}
            </Field>
            <Field label="Payment terms" optional>
              {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} value={pay} maxLength={2000} onChange={(e) => setPay(e.target.value)} />}
            </Field>
            <Field label="Conditions" optional>
              {(ids) => <Textarea id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} value={cond} maxLength={4000} onChange={(e) => setCond(e.target.value)} />}
            </Field>
            <Field label="Other terms" optional>
              {(ids) => <Textarea id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} value={other} maxLength={4000} onChange={(e) => setOther(e.target.value)} />}
            </Field>
          </>
        ) : null}
        {kind !== "withdrawn" ? (
          <Field label={kind === "expiry_amended" ? "New expiry" : "Expires"} optional={kind !== "expiry_amended"}>
            {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} type="datetime-local" value={expires} onChange={(e) => setExpires(e.target.value)} required={kind === "expiry_amended"} />}
          </Field>
        ) : null}
        <Field label="Source" hint="The letter, email or call it came from.">
          {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} value={source} maxLength={500} onChange={(e) => setSource(e.target.value)} required />}
        </Field>
        {corrects ? (
          <Field label="What was wrong" optional>
            {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} />}
          </Field>
        ) : null}
      </div>
      <div className="flex gap-2">
        <Button type="submit" size="sm" variant="primary" disabled={busy || !source.trim() || cents === false}>
          {corrects ? "Save correction" : "Save entry"}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function InstructionForm({ n, corrects, act, onClose }: { n: Negotiation; corrects?: ClientInstruction; act: Act; onClose: () => void }) {
  const revisions = n.events.filter((e) => e.correctedByRevision === null).map((e) => e.revision);
  const [revision, setRevision] = useState(String(corrects?.answersRevision ?? revisions.at(-1) ?? 1));
  const [instruction, setInstruction] = useState<Instruction>(corrects?.instruction ?? "reject");
  const [counter, setCounter] = useState("");
  const [detail, setDetail] = useState(corrects?.detail ?? "");
  const [given, setGiven] = useState(nowLocal);
  const [channel, setChannel] = useState<Channel>(corrects?.channel ?? "phone");
  const [speaker, setSpeaker] = useState(corrects?.speaker ?? "");
  const [busy, setBusy] = useState(false);
  const cents = parseAmount(counter);
  const givenAt = localToIso(given);
  return (
    <form
      aria-label={corrects ? "Correct the client's instruction" : "Record the client's instruction"}
      className="flex flex-col gap-3 rounded-lg border border-line p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (cents === false || !givenAt) return;
        setBusy(true);
        const ok = await act(
          () =>
            confirmInstruction(n.id, {
              answersRevision: Number(revision),
              instruction,
              counterCents: instruction === "counter" ? cents : null,
              detail: detail || null,
              givenAt,
              channel,
              speaker,
              correctsId: corrects?.id ?? null,
            }),
          "The client's instruction is recorded.",
        );
        setBusy(false);
        if (ok) onClose();
      }}
    >
      <p className="text-sm text-ink-2">Record only what the client said. Your own view belongs in an assessment.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Answers revision">
          {({ id }) => <Select id={id} value={revision} onValueChange={setRevision} options={revisions.map((r) => ({ value: String(r), label: `Revision ${r}` }))} />}
        </Field>
        <Field label="Instruction">
          {({ id }) => (
            <Select id={id} value={instruction} onValueChange={(v) => setInstruction(v as Instruction)} options={INSTRUCTIONS.map((i) => ({ value: i, label: INSTRUCTION[i] }))} />
          )}
        </Field>
        {instruction === "counter" ? (
          <Field label="Counter at" optional error={cents === false ? "Enter an amount such as 600000." : undefined}>
            {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} inputMode="decimal" value={counter} onChange={(e) => setCounter(e.target.value)} />}
          </Field>
        ) : null}
        <Field label="Who said it">{(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} value={speaker} maxLength={200} onChange={(e) => setSpeaker(e.target.value)} required />}</Field>
        <Field label="When">{(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} type="datetime-local" value={given} onChange={(e) => setGiven(e.target.value)} required />}</Field>
        <Field label="How">
          {({ id }) => <Select id={id} value={channel} onValueChange={(v) => setChannel(v as Channel)} options={CHANNELS.map((c) => ({ value: c, label: CHANNEL[c] }))} />}
        </Field>
        <Field label="Details" optional>
          {(ids) => <Textarea id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} value={detail} maxLength={4000} onChange={(e) => setDetail(e.target.value)} />}
        </Field>
      </div>
      <div className="flex gap-2">
        <Button type="submit" size="sm" variant="primary" disabled={busy || !speaker.trim() || !givenAt || cents === false}>
          Save instruction
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function NoteForm({ n, act, onClose }: { n: Negotiation; act: Act; onClose: () => void }) {
  const [kind, setKind] = useState<CounselNoteKind>("assessment");
  const [revision, setRevision] = useState(String(n.latestRevision ?? 1));
  const [body, setBody] = useState("");
  const [low, setLow] = useState("");
  const [high, setHigh] = useState("");
  const [given, setGiven] = useState(nowLocal);
  const [channel, setChannel] = useState<Channel>("meeting");
  const [busy, setBusy] = useState(false);
  const lowCents = parseAmount(low);
  const highCents = parseAmount(high);
  return (
    <form
      aria-label="Add assessment or advice"
      className="flex flex-col gap-3 rounded-lg border border-line p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (lowCents === false || highCents === false) return;
        setBusy(true);
        const ok = await act(
          () =>
            addCounselNote(n.id, {
              kind,
              againstRevision: Number(revision),
              body,
              lowCents,
              highCents,
              givenAt: kind === "advice" ? localToIso(given) : null,
              channel: kind === "advice" ? channel : null,
            }),
          `${NOTE_KIND[kind]} saved.`,
        );
        setBusy(false);
        if (ok) onClose();
      }}
    >
      <Segmented
        aria-label="Kind"
        size="sm"
        value={kind}
        onValueChange={setKind}
        options={[
          { value: "assessment", label: "Assessment" },
          { value: "advice", label: "Advice to the client" },
        ]}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="On revision">
          {({ id }) => <Select id={id} value={revision} onValueChange={setRevision} options={n.events.map((e) => ({ value: String(e.revision), label: `Revision ${e.revision}` }))} />}
        </Field>
        <Field label="Range low" optional error={lowCents === false ? "Enter an amount." : undefined}>
          {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} inputMode="decimal" value={low} onChange={(e) => setLow(e.target.value)} />}
        </Field>
        <Field label="Range high" optional error={highCents === false ? "Enter an amount." : undefined}>
          {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} inputMode="decimal" value={high} onChange={(e) => setHigh(e.target.value)} />}
        </Field>
        {kind === "advice" ? (
          <>
            <Field label="Given">{(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} type="datetime-local" value={given} onChange={(e) => setGiven(e.target.value)} required />}</Field>
            <Field label="How">
              {({ id }) => <Select id={id} value={channel} onValueChange={(v) => setChannel(v as Channel)} options={CHANNELS.map((c) => ({ value: c, label: CHANNEL[c] }))} />}
            </Field>
          </>
        ) : null}
      </div>
      <Field label={kind === "advice" ? "Advice given" : "Assessment"}>
        {(ids) => <Textarea id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} value={body} maxLength={20000} onChange={(e) => setBody(e.target.value)} required />}
      </Field>
      <div className="flex gap-2">
        <Button type="submit" size="sm" variant="primary" disabled={busy || !body.trim() || lowCents === false || highCents === false}>
          Save note
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
