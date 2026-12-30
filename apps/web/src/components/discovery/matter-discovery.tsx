"use client";

import type { DiscoveryFilter, DiscoveryItem, DiscoveryKind, DiscoverySet, ObjectionOutcome } from "@spector/db";
import { ChevronRight } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import {
  assignItem,
  extendDeadline,
  linkProduction,
  listMatterDiscovery,
  newDiscoveryItem,
  newDiscoverySet,
  raiseObjection,
  recordResponse,
  resolveObjection,
  reviewResponse,
  unlinkProduction,
  type Done,
} from "@/app/(paper)/(app)/matters/[id]/discovery/actions";
import { listMatterRecords, type RecordSummary } from "@/app/(paper)/(app)/matters/[id]/records/actions";
import { cn } from "@/lib/cn";
import { Badge, Button, Callout, Checkbox, EmptyState, Field, FOCUS_RING, Input, Segmented, Select, Skeleton, Textarea } from "../ui";
import {
  DISCOVERY_KIND,
  DISCOVERY_STATE,
  FILTER_LABEL,
  filterCounts,
  filterDiscoveryItems,
  formatDay,
  OBJECTION_OUTCOME,
  subpartLine,
} from "./discovery-copy";

type Person = { id: string; name: string };
type Act = (fn: () => Promise<Done>, done?: string) => Promise<boolean>;

const FILTERS: DiscoveryFilter[] = ["all", "late", "incomplete", "disputed"];

/**
 * A matter's discovery register (O: firm operations, slice 4): sets received and served, each request and subpart
 * with its state, deadline, objections, responses (every version kept), reviews, extensions and productions. People
 * enter everything; nothing is sent from here. An attorney resolves substantive objections and reviews responses.
 */
export function MatterDiscovery({
  matterId,
  readOnly,
  canDecide,
  members,
}: {
  matterId: string;
  readOnly: boolean;
  /** An attorney, admin or owner: who resolves substantive objections and reviews responses. */
  canDecide: boolean;
  members: Person[];
}) {
  const [sets, setSets] = useState<DiscoverySet[] | null | "error">(null);
  const [records, setRecords] = useState<RecordSummary[]>([]);
  const [filter, setFilter] = useState<DiscoveryFilter>("all");
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState<{ tone: "ok" | "danger"; text: string } | null>(null);

  const refresh = useCallback(async () => {
    const [list, recs] = await Promise.all([listMatterDiscovery(matterId), listMatterRecords(matterId)]);
    setSets(list ?? "error");
    setRecords((recs ?? []).filter((r) => !r.removedAt));
  }, [matterId]);

  useEffect(() => {
    let live = true;
    void Promise.all([listMatterDiscovery(matterId), listMatterRecords(matterId)]).then(([list, recs]) => {
      if (!live) return;
      setSets(list ?? "error");
      setRecords((recs ?? []).filter((r) => !r.removedAt));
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

  if (sets === null)
    return (
      <div className="flex flex-col gap-2" aria-busy="true" aria-label="Loading discovery">
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-8 w-full" />
      </div>
    );
  if (sets === "error")
    return <Callout tone="danger" title="Discovery couldn't be loaded." action={<Button size="sm" onClick={() => void refresh()}>Try again</Button>} />;

  const counts = filterCounts(sets.flatMap((s) => s.items));
  const ctx: ItemContext = { readOnly, canDecide, members, records, act };

  return (
    <section aria-label="Discovery" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented
          aria-label="Show"
          size="sm"
          value={filter}
          onValueChange={setFilter}
          options={FILTERS.map((f) => ({ value: f, label: `${FILTER_LABEL[f]} ${counts[f]}` }))}
        />
        {readOnly || adding ? null : (
          <Button size="sm" onClick={() => setAdding(true)}>
            New set
          </Button>
        )}
      </div>

      {notice ? (
        <p role="status" className={cn("text-sm", notice.tone === "danger" ? "text-danger" : "text-ink-2")}>
          {notice.text}
        </p>
      ) : null}

      {adding ? <NewSetForm matterId={matterId} act={act} onClose={() => setAdding(false)} /> : null}

      {sets.length === 0 ? (
        <EmptyState title="No discovery yet">
          {readOnly ? "This matter has no discovery." : "Add each set served on your client or by you, then track its requests one by one."}
        </EmptyState>
      ) : (
        sets.map((s) => <SetCard key={s.id} set={s} filter={filter} ctx={ctx} />)
      )}
    </section>
  );
}

type ItemContext = { readOnly: boolean; canDecide: boolean; members: Person[]; records: RecordSummary[]; act: Act };

function NewSetForm({ matterId, act, onClose }: { matterId: string; act: Act; onClose: () => void }) {
  const [direction, setDirection] = useState<"received" | "served">("received");
  const [kind, setKind] = useState<DiscoveryKind>("interrogatories");
  const [title, setTitle] = useState("");
  const [party, setParty] = useState("");
  const [served, setServed] = useState("");
  const [due, setDue] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="flex flex-col gap-3 rounded-lg border border-line p-4"
      aria-label="New discovery set"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        const ok = await act(
          () => newDiscoverySet(matterId, { direction, kind, title, otherParty: party || null, servedOn: served, responseDueOn: due }),
          `${title.trim()} added.`,
        );
        setBusy(false);
        if (ok) onClose();
      }}
    >
      <Segmented
        aria-label="Direction"
        size="sm"
        value={direction}
        onValueChange={setDirection}
        options={[
          { value: "received", label: "Served on us" },
          { value: "served", label: "Served by us" },
        ]}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Title">{(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} required />}</Field>
        <Field label="Kind">
          {({ id }) => (
            <Select
              id={id}
              value={kind}
              onValueChange={(v) => setKind(v as DiscoveryKind)}
              options={(Object.keys(DISCOVERY_KIND) as DiscoveryKind[]).map((k) => ({ value: k, label: DISCOVERY_KIND[k] }))}
            />
          )}
        </Field>
        <Field label={direction === "received" ? "Served by" : "Served on"} optional>
          {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} value={party} maxLength={200} onChange={(e) => setParty(e.target.value)} />}
        </Field>
        <Field label="Served" optional>
          {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} type="date" value={served} onChange={(e) => setServed(e.target.value)} />}
        </Field>
        <Field label="Responses due" optional>
          {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} type="date" value={due} onChange={(e) => setDue(e.target.value)} />}
        </Field>
      </div>
      <div className="flex gap-2">
        <Button type="submit" size="sm" variant="primary" disabled={busy || !title.trim()}>
          Add set
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function SetCard({ set, filter, ctx }: { set: DiscoverySet; filter: DiscoveryFilter; ctx: ItemContext }) {
  const [adding, setAdding] = useState(false);
  const [extending, setExtending] = useState(false);
  const items = filterDiscoveryItems(set.items, filter);
  const nextNumber = Math.max(0, ...set.items.map((i) => i.number)) + 1;
  const due = set.extensions.at(-1)?.dueOn ?? set.responseDueOn;
  return (
    <article className="flex flex-col gap-3 rounded-lg border border-line p-4" aria-label={set.title}>
      <header className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-col gap-1">
          <h3 className="font-medium text-ink">{set.title}</h3>
          <p className="text-sm text-ink-2">
            {DISCOVERY_KIND[set.kind]} · {set.direction === "received" ? "Served on us" : "Served by us"}
            {set.otherParty ? ` · ${set.direction === "received" ? "by" : "on"} ${set.otherParty}` : ""}
            {set.servedOn ? ` · served ${formatDay(set.servedOn)}` : ""}
            {due ? ` · responses due ${formatDay(due)}` : ""}
          </p>
          {set.extensions.length > 0 ? (
            <ul className="text-xs text-muted">
              {set.extensions.map((e) => (
                <li key={e.id}>
                  Extended from {formatDay(e.priorDueOn)} to {formatDay(e.dueOn)}: {e.reason} ({e.recordedByName})
                </li>
              ))}
            </ul>
          ) : null}
        </div>
        {ctx.readOnly ? null : (
          <div className="flex gap-1">
            <Button size="xs" variant="ghost" onClick={() => setExtending((v) => !v)}>
              Extend
            </Button>
            <Button size="xs" onClick={() => setAdding((v) => !v)}>
              Add request
            </Button>
          </div>
        )}
      </header>
      {extending ? <ExtendForm setId={set.id} itemId={null} act={ctx.act} onClose={() => setExtending(false)} /> : null}
      {adding ? <ItemForm setId={set.id} parentId={null} number={nextNumber} act={ctx.act} onClose={() => setAdding(false)} /> : null}
      {set.items.length === 0 ? (
        <p className="text-sm text-muted">No requests yet.</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-muted">Nothing here matches.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line">
          {items.map((i) => (
            <ItemRow key={i.id} item={i} setId={set.id} ctx={ctx} />
          ))}
        </ul>
      )}
    </article>
  );
}

function ItemRow({ item, setId, ctx, nested = false }: { item: DiscoveryItem; setId: string; ctx: ItemContext; nested?: boolean }) {
  const [open, setOpen] = useState(false);
  const state = DISCOVERY_STATE[item.state];
  const sub = subpartLine(item);
  return (
    <li className={cn("flex flex-col gap-2 py-2", nested && "pl-6")}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={cn("flex w-full items-start gap-2 rounded text-left", FOCUS_RING)}
      >
        <ChevronRight aria-hidden className={cn("mt-0.5 size-4 shrink-0 text-icon transition-transform", open && "rotate-90")} />
        <span className="w-12 shrink-0 font-medium tabular-nums text-ink">{item.label}</span>
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 text-sm text-ink">{item.body}</span>
          <span className="block text-xs text-muted">
            {sub ? `${sub} · ` : ""}
            {item.assignedToName ? `${item.assignedToName} · ` : ""}
            {item.dueOn ? <span className={cn(item.late && "font-medium text-danger")}>due {formatDay(item.dueOn)}</span> : "no deadline"}
          </span>
        </span>
        <span className="flex shrink-0 gap-1">
          {item.late ? <Badge tone="danger">Late</Badge> : null}
          <Badge tone={state.tone}>{state.label}</Badge>
        </span>
      </button>
      {open ? <ItemDetail item={item} setId={setId} ctx={ctx} /> : null}
      {item.subparts.length > 0 ? (
        <ul className="flex flex-col">
          {item.subparts.map((s) => (
            <ItemRow key={s.id} item={s} setId={setId} ctx={ctx} nested />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function ItemDetail({ item, setId, ctx }: { item: DiscoveryItem; setId: string; ctx: ItemContext }) {
  const [form, setForm] = useState<"response" | "objection" | "subpart" | "extend" | "link" | null>(null);
  const latest = item.responses.at(-1);
  const reviewedLatest = latest ? item.reviews.some((r) => r.version === latest.version) : false;
  const takesResponses = item.subpartCount === 0;
  const takesSubparts = item.parentId === null && item.responses.length === 0;
  const close = () => setForm(null);
  return (
    <div className="ml-6 flex flex-col gap-3 rounded-md bg-surface p-3 text-sm">
      <p className="whitespace-pre-wrap text-ink">{item.body}</p>

      {!ctx.readOnly ? (
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-ink-2">
            Assigned to
            <Select
              aria-label={`Assign ${item.label}`}
              value={item.assignedToId ?? "none"}
              onValueChange={(v) => void ctx.act(() => assignItem(item.id, v === "none" ? null : v), "Assignment saved.")}
              options={[{ value: "none", label: "No one" }, ...ctx.members.map((m) => ({ value: m.id, label: m.name }))]}
            />
          </label>
        </div>
      ) : item.assignedToName ? (
        <p className="text-ink-2">Assigned to {item.assignedToName}</p>
      ) : null}

      <History title="Responses">
        {item.responses.length === 0 ? null : (
          <ol className="flex flex-col gap-2">
            {[...item.responses].reverse().map((r) => {
              const review = item.reviews.find((v) => v.version === r.version);
              return (
                <li key={r.id} className={cn(r !== latest && "text-muted")}>
                  <span className="text-xs font-medium">
                    Version {r.version}
                    {r === latest ? " (current)" : ""} · {r.recordedByName}
                    {r.servedOn ? ` · served ${formatDay(r.servedOn)}` : ""}
                    {review ? ` · reviewed by ${review.reviewedByName}` : ""}
                  </span>
                  <p className="whitespace-pre-wrap">{r.body}</p>
                </li>
              );
            })}
          </ol>
        )}
      </History>

      <History title="Objections">
        {item.objections.length === 0 ? null : (
          <ul className="flex flex-col gap-2">
            {item.objections.map((o) => (
              <li key={o.id} className="flex flex-col gap-1">
                <span>
                  <Badge tone={o.outcome ? "neutral" : o.substantive ? "danger" : "warn"}>{o.substantive ? "Substantive" : "Form"}</Badge>{" "}
                  {o.ground} <span className="text-xs text-muted">({o.raisedByName})</span>
                </span>
                {o.outcome ? (
                  <span className="text-xs text-muted">
                    {OBJECTION_OUTCOME[o.outcome]} by {o.resolvedByName}
                    {o.resolvedAgainstVersion ? ` against version ${o.resolvedAgainstVersion}` : ""}
                    {o.outcomeNote ? `: ${o.outcomeNote}` : ""}
                  </span>
                ) : ctx.readOnly ? null : o.substantive && !ctx.canDecide ? (
                  <span className="text-xs text-muted">Waiting for an attorney to resolve it.</span>
                ) : (
                  <ResolveForm objectionId={o.id} act={ctx.act} />
                )}
              </li>
            ))}
          </ul>
        )}
      </History>

      {item.productions.length > 0 ? (
        <History title="Produced">
          <ul className="flex flex-col gap-1">
            {item.productions.map((p) => (
              <li key={p.id} className={cn("flex items-center justify-between gap-2", p.unlinkedAt && "text-muted line-through")}>
                <span>
                  {p.fileName}
                  {p.bates ? ` · ${p.bates}` : ""} <span className="text-xs text-muted">({p.linkedByName})</span>
                </span>
                {p.unlinkedAt || ctx.readOnly ? null : (
                  <Button size="xs" variant="ghost" onClick={() => void ctx.act(() => unlinkProduction(p.id), "Record unlinked.")}>
                    Unlink<span className="sr-only"> {p.fileName}</span>
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </History>
      ) : null}

      {item.extensions.length > 0 ? (
        <History title="Extensions">
          <ul className="text-xs text-muted">
            {item.extensions.map((e) => (
              <li key={e.id}>
                From {formatDay(e.priorDueOn)} to {formatDay(e.dueOn)}: {e.reason} ({e.recordedByName})
              </li>
            ))}
          </ul>
        </History>
      ) : null}

      {ctx.readOnly ? null : (
        <div className="flex flex-wrap gap-1">
          {takesResponses ? (
            <Button size="xs" onClick={() => setForm("response")}>
              {latest ? "Replace response" : "Record response"}
            </Button>
          ) : null}
          {latest && !reviewedLatest && ctx.canDecide ? (
            <Button size="xs" variant="ghost" onClick={() => void ctx.act(() => reviewResponse(latest.id), `Version ${latest.version} reviewed.`)}>
              Mark version {latest.version} reviewed
            </Button>
          ) : null}
          <Button size="xs" variant="ghost" onClick={() => setForm("objection")}>
            Object
          </Button>
          {takesSubparts ? (
            <Button size="xs" variant="ghost" onClick={() => setForm("subpart")}>
              Add subpart
            </Button>
          ) : null}
          <Button size="xs" variant="ghost" onClick={() => setForm("extend")}>
            Extend
          </Button>
          <Button size="xs" variant="ghost" onClick={() => setForm("link")} disabled={ctx.records.length === 0}>
            Link a record
          </Button>
        </div>
      )}

      {form === "response" ? <ResponseForm itemId={item.id} act={ctx.act} onClose={close} replacing={latest?.version ?? null} /> : null}
      {form === "objection" ? <ObjectionForm itemId={item.id} act={ctx.act} onClose={close} /> : null}
      {form === "subpart" ? <ItemForm setId={setId} parentId={item.id} number={item.number} act={ctx.act} onClose={close} /> : null}
      {form === "extend" ? <ExtendForm setId={setId} itemId={item.id} act={ctx.act} onClose={close} /> : null}
      {form === "link" ? <LinkForm itemId={item.id} records={ctx.records} act={ctx.act} onClose={close} /> : null}
    </div>
  );
}

function History({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <h4 className="text-xs font-medium uppercase tracking-wide text-muted">{title}</h4>
      {children ?? <p className="text-muted">None yet.</p>}
    </div>
  );
}

function Actions({ busy, label, disabled, onClose }: { busy: boolean; label: string; disabled?: boolean; onClose: () => void }) {
  return (
    <div className="flex gap-2">
      <Button type="submit" size="xs" variant="primary" disabled={busy || disabled}>
        {label}
      </Button>
      <Button type="button" size="xs" variant="ghost" onClick={onClose}>
        Cancel
      </Button>
    </div>
  );
}

/** A small form that submits once and closes when the action went through. */
function useSubmit(onClose: () => void) {
  const [busy, setBusy] = useState(false);
  return {
    busy,
    submit: async (e: React.FormEvent, run: () => Promise<boolean>) => {
      e.preventDefault();
      setBusy(true);
      const ok = await run();
      setBusy(false);
      if (ok) onClose();
    },
  };
}

function ItemForm({ setId, parentId, number, act, onClose }: { setId: string; parentId: string | null; number: number; act: Act; onClose: () => void }) {
  const [n, setN] = useState(String(number));
  const [body, setBody] = useState("");
  const { busy, submit } = useSubmit(onClose);
  return (
    <form
      aria-label={parentId ? "New subpart" : "New request"}
      className="flex flex-col gap-2"
      onSubmit={(e) =>
        submit(e, () => act(() => newDiscoveryItem(setId, parentId ? { parentId, body } : { number: Number(n), body }), parentId ? "Subpart added." : `Request ${n} added.`))
      }
    >
      {parentId ? null : (
        <Field label="Number">{(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} type="number" min={1} max={9999} value={n} onChange={(e) => setN(e.target.value)} className="w-24" />}</Field>
      )}
      <Field label={parentId ? "Subpart text" : "Request text"}>
        {(ids) => <Textarea id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} value={body} maxLength={20000} onChange={(e) => setBody(e.target.value)} required />}
      </Field>
      <Actions busy={busy} label={parentId ? "Save subpart" : "Save request"} disabled={!body.trim()} onClose={onClose} />
    </form>
  );
}

function ResponseForm({ itemId, replacing, act, onClose }: { itemId: string; replacing: number | null; act: Act; onClose: () => void }) {
  const [body, setBody] = useState("");
  const [served, setServed] = useState("");
  const { busy, submit } = useSubmit(onClose);
  return (
    <form
      aria-label={replacing ? "Replace the response" : "Record a response"}
      className="flex flex-col gap-2"
      onSubmit={(e) => submit(e, () => act(() => recordResponse(itemId, { body, servedOn: served }), replacing ? `Version ${replacing + 1} recorded; version ${replacing} is kept.` : "Response recorded."))}
    >
      <Field label="Response" hint={replacing ? `Version ${replacing} stays on the record.` : undefined}>
        {(ids) => <Textarea id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} value={body} maxLength={50000} onChange={(e) => setBody(e.target.value)} required />}
      </Field>
      <Field label="Served" optional>
        {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} type="date" value={served} onChange={(e) => setServed(e.target.value)} className="w-44" />}
      </Field>
      <Actions busy={busy} label="Save response" disabled={!body.trim()} onClose={onClose} />
    </form>
  );
}

function ObjectionForm({ itemId, act, onClose }: { itemId: string; act: Act; onClose: () => void }) {
  const [ground, setGround] = useState("");
  const [substantive, setSubstantive] = useState(false);
  const { busy, submit } = useSubmit(onClose);
  return (
    <form aria-label="Objection" className="flex flex-col gap-2" onSubmit={(e) => submit(e, () => act(() => raiseObjection(itemId, { ground, substantive }), "Objection recorded."))}>
      <Field label="Ground">{(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} value={ground} maxLength={2000} onChange={(e) => setGround(e.target.value)} required />}</Field>
      <label className="flex items-center gap-2 text-ink-2">
        <Checkbox checked={substantive} onCheckedChange={(v) => setSubstantive(v === true)} />
        Substantive (privilege, relevance, burden): an attorney resolves it
      </label>
      <Actions busy={busy} label="Record objection" disabled={!ground.trim()} onClose={onClose} />
    </form>
  );
}

function ResolveForm({ objectionId, act }: { objectionId: string; act: Act }) {
  const [outcome, setOutcome] = useState<ObjectionOutcome>("resolved");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      aria-label="Resolve objection"
      className="flex flex-wrap items-end gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        await act(() => resolveObjection(objectionId, { outcome, note: note || null }), "Objection resolved.");
        setBusy(false);
      }}
    >
      <Select
        aria-label="Outcome"
        value={outcome}
        onValueChange={(v) => setOutcome(v as ObjectionOutcome)}
        options={(Object.keys(OBJECTION_OUTCOME) as ObjectionOutcome[]).map((o) => ({ value: o, label: OBJECTION_OUTCOME[o] }))}
      />
      <Input aria-label="Note" placeholder="Note (optional)" value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} className="w-56" />
      <Button type="submit" size="xs" disabled={busy}>
        Resolve
      </Button>
    </form>
  );
}

function ExtendForm({ setId, itemId, act, onClose }: { setId: string; itemId: string | null; act: Act; onClose: () => void }) {
  const [due, setDue] = useState("");
  const [reason, setReason] = useState("");
  const { busy, submit } = useSubmit(onClose);
  return (
    <form aria-label="Extension" className="flex flex-wrap items-end gap-2" onSubmit={(e) => submit(e, () => act(() => extendDeadline(setId, { itemId, dueOn: due, reason }), "Deadline extended."))}>
      <Field label="New deadline">{(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} type="date" value={due} onChange={(e) => setDue(e.target.value)} required className="w-44" />}</Field>
      <Field label="Why" className="min-w-56 flex-1">
        {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} value={reason} maxLength={1000} onChange={(e) => setReason(e.target.value)} placeholder="Stipulated by letter" required />}
      </Field>
      <Actions busy={busy} label="Save extension" disabled={!due || !reason.trim()} onClose={onClose} />
    </form>
  );
}

function LinkForm({ itemId, records, act, onClose }: { itemId: string; records: RecordSummary[]; act: Act; onClose: () => void }) {
  const [file, setFile] = useState(records[0]?.id ?? "");
  const [bates, setBates] = useState("");
  const { busy, submit } = useSubmit(onClose);
  return (
    <form aria-label="Link a record" className="flex flex-wrap items-end gap-2" onSubmit={(e) => submit(e, () => act(() => linkProduction(itemId, { fileId: file, bates: bates || null }), "Record linked."))}>
      <Field label="Record">
        {({ id }) => <Select id={id} value={file} onValueChange={setFile} options={records.map((r) => ({ value: r.id, label: r.name }))} />}
      </Field>
      <Field label="Bates range" optional>
        {(ids) => <Input id={ids.id} aria-describedby={ids.describedBy} invalid={ids.invalid} value={bates} maxLength={100} onChange={(e) => setBates(e.target.value)} placeholder="ABC000001–ABC000240" />}
      </Field>
      <Actions busy={busy} label="Link" disabled={!file} onClose={onClose} />
    </form>
  );
}
