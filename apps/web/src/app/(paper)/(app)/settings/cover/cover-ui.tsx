"use client";

import type { Cover, CoverMatter, CoverMove, MovableTask } from "@spector/db";
import { useEffect, useState, useTransition } from "react";
import { untilWords } from "@/components/access/access-ui";
import { Badge, Button, Callout, Checkbox, Dialog, EmptyState, Field, Input, Radios, Select, Textarea, type BadgeTone } from "@/components/ui";
import { formatWhen } from "../settings-ui";
import {
  coverableMattersAction,
  decideMoveAction,
  endCoverAction,
  grantCoverAction,
  requestMoveAction,
  reviewFlagAction,
  type CoverResult,
} from "./actions";
import { COVER_COPY as COPY, moveLabel, STATE_LABEL } from "./cover-copy";

type Person = { id: string; name: string };

const STATE_TONE: Record<Cover["state"], BadgeTone> = { live: "blue", scheduled: "neutral", ended: "outline" };

export function CoverBoard({
  covers,
  movable,
  people,
  viewerId,
  canGrantForOthers,
  timeZone,
}: {
  covers: Cover[];
  movable: MovableTask[];
  people: Person[];
  viewerId: string;
  canGrantForOthers: boolean;
  timeZone: string;
}) {
  const [open, setOpen] = useState(false);
  const [result, setResult] = useState<CoverResult | null>(null);
  const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? "A former colleague";
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-4">
        <p role="status" aria-live="polite" className={result && !result.ok ? "text-sm text-danger" : "text-sm text-muted"}>
          {result ? (result.ok ? result.message : result.error) : null}
        </p>
        <Dialog
          open={open}
          onOpenChange={setOpen}
          title={COPY.grant}
          description="Choose the matters, who covers them and until when."
          trigger={<Button variant="primary">{COPY.grant}</Button>}
          width={560}
        >
          <GrantForm
            people={people}
            viewerId={viewerId}
            canGrantForOthers={canGrantForOthers}
            onDone={(r) => {
              setResult(r);
              if (r.ok) setOpen(false);
            }}
          />
        </Dialog>
      </div>
      {covers.length === 0 ? (
        <EmptyState title={COPY.empty} />
      ) : (
        <ul className="flex flex-col gap-3">
          {covers.map((c) => (
            <li key={c.id}>
              <CoverCard
                cover={c}
                movable={movable.filter((m) => m.coverId === c.id)}
                nameOf={nameOf}
                viewerId={viewerId}
                canEndAny={canGrantForOthers}
                timeZone={timeZone}
                onResult={setResult}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function GrantForm({
  people,
  viewerId,
  canGrantForOthers,
  onDone,
}: {
  people: Person[];
  viewerId: string;
  canGrantForOthers: boolean;
  onDone: (r: CoverResult) => void;
}) {
  const [principal, setPrincipal] = useState(viewerId);
  const [substitute, setSubstitute] = useState("");
  // The matters loaded for a principal; a stale answer (for someone chosen before) reads as still loading.
  const [loaded, setLoaded] = useState<{ principal: string; matters: CoverMatter[] } | null>(null);
  const matters = loaded?.principal === principal ? loaded.matters : null;
  const [chosen, setChosen] = useState<string[]>([]);
  const [through, setThrough] = useState("");
  const [tasks, setTasks] = useState(true);
  const [activity, setActivity] = useState(false);
  const [onEnd, setOnEnd] = useState("return");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    let live = true;
    void coverableMattersAction(principal).then((m) => {
      if (live) setLoaded({ principal, matters: m });
    });
    return () => {
      live = false;
    };
  }, [principal]);

  const others = people.filter((p) => p.id !== principal);
  const submit = () =>
    start(async () => {
      const r = await grantCoverAction({
        principalId: principal,
        substituteId: substitute,
        matterIds: chosen,
        through,
        actions: [...(tasks ? ["tasks"] : []), ...(activity ? ["activity"] : [])],
        onEnd,
        note,
      });
      if (r.ok) onDone(r);
      else setError(r.error);
    });

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      {canGrantForOthers ? (
        <Field label="Whose matters">
          {({ id }) => <Select
              id={id}
              value={principal}
              onValueChange={(v) => {
                setPrincipal(v);
                setChosen([]);
              }}
              options={people.map((p) => ({ value: p.id, label: p.name }))} />}
        </Field>
      ) : null}
      <Field label="Who covers">
        {({ id }) => (
          <Select id={id} value={substitute} onValueChange={setSubstitute} placeholder="Choose a colleague" options={others.map((p) => ({ value: p.id, label: p.name }))} />
        )}
      </Field>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1.5 text-sm font-medium text-ink">Matters</legend>
        {matters === null ? (
          <p className="text-sm text-muted">Loading…</p>
        ) : matters.length === 0 ? (
          <p className="text-sm text-muted">No matters to cover. Walled matters are covered by adding someone to the team.</p>
        ) : (
          <div className="flex max-h-48 flex-col gap-2 overflow-y-auto">
            {matters.map((m) => (
              <label key={m.id} className="flex items-center gap-2.5 text-sm text-ink">
                <Checkbox
                  checked={chosen.includes(m.id)}
                  onCheckedChange={(v) => setChosen((c) => (v === true ? [...c, m.id] : c.filter((x) => x !== m.id)))}
                />
                <span>
                  {m.name} <span className="text-muted">{m.number}</span>
                </span>
              </label>
            ))}
          </div>
        )}
      </fieldset>
      <Field label="Last day of cover" hint="Access ends at midnight after this day, in the firm's time zone.">
        {({ id, describedBy }) => <Input id={id} type="date" value={through} onChange={(e) => setThrough(e.target.value)} aria-describedby={describedBy} required />}
      </Field>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1.5 text-sm font-medium text-ink">Besides reading the matters, they can</legend>
        <label className="flex items-center gap-2.5 text-sm text-ink">
          <Checkbox checked={tasks} onCheckedChange={(v) => setTasks(v === true)} /> Work and complete tasks
        </label>
        <label className="flex items-center gap-2.5 text-sm text-ink">
          <Checkbox checked={activity} onCheckedChange={(v) => setActivity(v === true)} /> Log calls, notes and meetings
        </label>
      </fieldset>
      <fieldset>
        <legend className="mb-2 text-sm font-medium text-ink">When cover ends, tasks moved to them that nobody touched</legend>
        <Radios
          value={onEnd}
          onValueChange={setOnEnd}
          options={[
            { value: "return", label: "Go back", hint: "Completed tasks stay completed. Tasks changed by hand are flagged for review." },
            { value: "keep", label: "Stay with them" },
          ]}
        />
      </fieldset>
      <Field label="Note" optional>
        {({ id }) => <Textarea id={id} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />}
      </Field>
      {error ? <Callout tone="danger">{error}</Callout> : null}
      <div className="flex justify-end">
        <Button type="submit" variant="primary" loading={pending} disabled={!substitute || chosen.length === 0 || !through}>
          {COPY.grant}
        </Button>
      </div>
    </form>
  );
}

function CoverCard({
  cover,
  movable,
  nameOf,
  viewerId,
  canEndAny,
  timeZone,
  onResult,
}: {
  cover: Cover;
  movable: MovableTask[];
  nameOf: (id: string) => string;
  viewerId: string;
  canEndAny: boolean;
  timeZone: string;
  onResult: (r: CoverResult) => void;
}) {
  const [pending, start] = useTransition();
  const [task, setTask] = useState("");
  const act = (fn: () => Promise<CoverResult>) => start(async () => onResult(await fn()));
  const matterName = (id: string) => cover.matters.find((m) => m.id === id)?.name ?? "";
  const canEnd = cover.state !== "ended" && (canEndAny || viewerId === cover.grantedBy || viewerId === cover.principalId);
  const actions = [cover.actions.includes("tasks") ? "works tasks" : null, cover.actions.includes("activity") ? "logs activity" : null].filter(Boolean);

  return (
    <article className="rounded-lg border border-line bg-card p-4 shadow-xs">
      <header className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-ink">
            {nameOf(cover.substituteId)} covers for {nameOf(cover.principalId)}
          </h2>
          <p className="mt-0.5 text-xs text-muted">
            {cover.endedAt ? `Ended ${formatWhen(cover.endedAt, timeZone)}` : untilWords(cover.expiresAt, timeZone)}
            {" · "}Reads the matters{actions.length ? `, ${actions.join(" and ")}` : ""}
            {" · "}Granted by {nameOf(cover.grantedBy)}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Badge tone={STATE_TONE[cover.state]}>{STATE_LABEL[cover.state]}</Badge>
          {canEnd ? (
            <Button size="sm" variant="danger" disabled={pending} onClick={() => act(() => endCoverAction(cover.id))}>
              End now
            </Button>
          ) : null}
        </div>
      </header>
      {cover.note ? <p className="mt-2 text-sm text-ink-2">{cover.note}</p> : null}
      {cover.matters.length > 0 ? (
        <ul className="mt-3 flex flex-wrap gap-1.5">
          {cover.matters.map((m) => (
            <li key={m.id}>
              <Badge tone="neutral">{m.name}</Badge>
            </li>
          ))}
        </ul>
      ) : null}
      {cover.moves.length > 0 ? (
        <ul className="mt-3 divide-y divide-line border-t border-line">
          {cover.moves.map((m) => (
            <MoveRow
              key={m.id}
              move={m}
              matter={matterName(m.matterId)}
              cover={cover}
              viewerId={viewerId}
              pending={pending}
              act={act}
            />
          ))}
        </ul>
      ) : null}
      {cover.state === "live" && movable.length > 0 ? (
        <div className="mt-3 flex items-end gap-2">
          <Field label={`Move one of ${nameOf(cover.principalId)}'s tasks to the cover`} className="min-w-0 flex-1">
            {({ id }) => (
              <Select
                id={id}
                value={task}
                onValueChange={setTask}
                placeholder="Choose a task"
                options={movable.map((t) => ({ value: t.taskId, label: `${t.title} · ${matterName(t.matterId)}` }))}
              />
            )}
          </Field>
          <Button disabled={!task || pending} onClick={() => act(() => requestMoveAction(cover.id, task))}>
            Ask a supervisor
          </Button>
        </div>
      ) : null}
    </article>
  );
}

function MoveRow({
  move,
  matter,
  cover,
  viewerId,
  pending,
  act,
}: {
  move: CoverMove;
  matter: string;
  cover: Cover;
  viewerId: string;
  pending: boolean;
  act: (fn: () => Promise<CoverResult>) => void;
}) {
  // The database decides who supervises; these only hide buttons from people it would always refuse.
  const mayDecide = move.status === "pending" && viewerId !== move.requestedBy && viewerId !== cover.substituteId;
  const mayReview = move.outcome === "flagged" && !move.reviewed && viewerId !== cover.substituteId;
  return (
    <li className="flex items-center justify-between gap-4 py-2">
      <div className="min-w-0">
        <p className="truncate text-sm text-ink">{move.taskTitle ?? "A task"}</p>
        <p className="text-xs text-muted">
          {matter ? `${matter} · ` : ""}
          {moveLabel(move)}
          {move.flagReason ? ` · ${move.flagReason}` : ""}
        </p>
      </div>
      <div className="flex shrink-0 gap-2">
        {mayDecide ? (
          <>
            <Button size="sm" variant="primary" disabled={pending} onClick={() => act(() => decideMoveAction(move.id, true, move.requestRevision))}>
              Approve
            </Button>
            <Button size="sm" disabled={pending} onClick={() => act(() => decideMoveAction(move.id, false, move.requestRevision))}>
              Decline
            </Button>
          </>
        ) : null}
        {mayReview ? (
          <Button size="sm" disabled={pending} onClick={() => act(() => reviewFlagAction(move.id))}>
            Mark reviewed
          </Button>
        ) : null}
      </div>
    </li>
  );
}
