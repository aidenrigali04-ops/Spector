"use client";

import { changedAgo, REQUIRABLE_PROPERTIES, type RequirableProperty } from "@spector/core";
import { clsx } from "clsx";
import { ArrowDown, ArrowUp, Check, ChevronDown, GripVertical, Lock, Plus, Trash2 } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useEffect, useId, useRef, useState } from "react";
import { saveStages, stagesToEdit, type EditableStages, type StageDraft, type StagesSaved } from "@/app/(paper)/(app)/matters/stage-actions";
import type { PipelineChoice } from "@/server/crm/matters";
import { useShell } from "../shell/shell-context";
import { Button, Callout, Dialog, DialogClose, IconButton, Input, Select, Skeleton, menuItem } from "../ui";
import { useAnnounce } from "./properties";

/*
 * Edit stages, as HubSpot's pipeline editor: a row for each stage, with its name, how many days a
 * matter may sit in it before it has stalled, and what a matter needs before it moves in. Stages are
 * dragged or moved up and down, added and removed. Open and Closed end the intake pipeline as they are:
 * only what they require changes. A removed stage that holds matters asks where they go. Nothing changes
 * until Save, and then everything does at once. Mounted while open, so each opening starts from the
 * pipeline as it's saved now.
 */

interface Row {
  /** Stable across moves, for React and for the keyboard: the stage's id, or a new stage's own. */
  key: string;
  id?: string;
  /** Its name as saved; empty for a new stage. */
  saved: string;
  name: string;
  /** As typed: empty is Never. */
  stall: string;
  required: RequirableProperty[];
  kind: "active" | "open" | "closed";
  matters: number;
}

type Field = "name" | "stall" | "up" | "down" | "where";
type Problem = { key: string; field: "name" | "stall" | "where"; message: string };

const OFFLINE = "Couldn't reach Spector. Check your connection and try again.";
const GRID = "sm:grid-cols-[20px_minmax(0,1fr)_120px_184px_104px]";

const toRows = (loaded: EditableStages): Row[] =>
  loaded.stages.map((s) => ({
    key: s.id,
    id: s.id,
    saved: s.name,
    name: s.name,
    stall: s.stalledAfterDays === null ? "" : String(s.stalledAfterDays),
    required: s.required,
    kind: s.kind,
    matters: s.matters,
  }));

const mattersWord = (n: number) => `${n} ${n === 1 ? "matter" : "matters"}`;

export function StageEditor({ pipeline, timeZone, onClose }: { pipeline: PipelineChoice; timeZone: string; onClose: () => void }) {
  const { notify } = useShell();
  const announce = useAnnounce();
  const formId = useId();
  const addButton = useRef<HTMLButtonElement>(null);
  const counter = useRef(0);

  const [loaded, setLoaded] = useState<EditableStages | null | "failed">(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [removed, setRemoved] = useState<Row[]>([]);
  const [moves, setMoves] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<Problem | null>(null);
  const [failure, setFailure] = useState<React.ReactNode>(null);
  const [saving, setSaving] = useState(false);
  const [dragging, setDragging] = useState<string | null>(null);

  const take = (next: EditableStages | null) => {
    setLoaded(next ?? "failed");
    if (!next) return;
    setRows(toRows(next));
    setRemoved([]);
    setMoves({});
    setProblem(null);
    setFailure(null);
  };
  const load = () =>
    stagesToEdit(pipeline.id).then(take, () => setLoaded("failed"));
  const reload = () => {
    setLoaded(null);
    void load();
  };

  useEffect(() => {
    let live = true;
    stagesToEdit(pipeline.id).then(
      (next) => live && take(next),
      () => live && setLoaded("failed"),
    );
    return () => {
      live = false;
    };
    // Read once, for the pipeline the editor opened on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Puts the keyboard on a row's field once the rows have rendered. */
  const focusField = (key: string, field: Field) =>
    requestAnimationFrame(() => {
      const el =
        field === "where"
          ? document.getElementById(`${formId}-where-${key}`)
          : document.getElementById(formId)?.querySelector<HTMLElement>(`[data-row="${key}"] [data-focus="${field}"]`);
      el?.focus();
    });

  const active = rows.filter((r) => r.kind === "active");
  const ends = rows.filter((r) => r.kind !== "active");
  const label = (r: Row) => r.name.trim() || `stage ${active.indexOf(r) + 1}`;
  /** Where a removed stage's matters can go: a saved stage this save keeps. */
  const destinations = [...active.filter((r) => r.id), ...ends];
  const waiting = removed.filter((r) => r.matters > 0);

  const edit = (key: string, patch: Partial<Row>) => {
    setRows((all) => all.map((r) => (r.key === key ? { ...r, ...patch } : r)));
    if (problem?.key === key) setProblem(null);
  };

  const reorder = (key: string, to: number) => {
    const from = active.findIndex((r) => r.key === key);
    if (from < 0 || to < 0 || to >= active.length || from === to) return false;
    const next = [...active];
    const [row] = next.splice(from, 1);
    next.splice(to, 0, row!);
    setRows([...next, ...ends]);
    announce(`${label(row!)} moved to ${to + 1} of ${active.length}`);
    return true;
  };

  const add = () => {
    counter.current += 1;
    const key = `new-${counter.current}`;
    setRows([...active, { key, saved: "", name: "", stall: "", required: [], kind: "active", matters: 0 }, ...ends]);
    focusField(key, "name");
  };

  const remove = (row: Row) => {
    if (active.length <= 1) return;
    const at = active.indexOf(row);
    setRows(rows.filter((r) => r.key !== row.key));
    if (row.id) setRemoved((all) => [...all, row]);
    if (problem?.key === row.key) setProblem(null);
    announce(row.matters > 0 ? `${label(row)} removed. Choose where its matters go.` : `${label(row)} removed`);
    // Its matters need somewhere to go: that question is the next thing to answer.
    const next = active[at + 1] ?? active[at - 1];
    if (row.matters > 0) focusField(row.key, "where");
    else if (next) focusField(next.key, "name");
    else requestAnimationFrame(() => addButton.current?.focus());
  };

  const keep = (row: Row) => {
    setRemoved((all) => all.filter((r) => r.key !== row.key));
    setMoves((all) => {
      const next = { ...all };
      delete next[row.key];
      return next;
    });
    setRows([...active, row, ...ends]);
    focusField(row.key, "name");
  };

  const show = (next: Problem) => {
    setProblem(next);
    focusField(next.key, next.field);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || !loaded || loaded === "failed") return;
    setFailure(null);
    // A removed stage's matters go somewhere first.
    const unplaced = waiting.find((r) => !moves[r.key]);
    if (unplaced) return show({ key: unplaced.key, field: "where", message: "Choose where its matters go." });

    const sent: Row[] = [...active, ...ends];
    const stages: StageDraft[] = sent.map((r) => ({
      id: r.id,
      name: r.name,
      stalledAfterDays: r.kind !== "active" || r.stall.trim() === "" ? null : Number(r.stall),
      required: r.required,
    }));
    setSaving(true);
    let result: StagesSaved;
    try {
      result = await saveStages({ pipelineId: loaded.pipeline.id, expectedUpdatedAt: loaded.updatedAt, stages, moves });
    } catch {
      setSaving(false);
      setFailure(OFFLINE);
      return;
    }
    setSaving(false);
    if (result.ok) {
      onClose();
      notify("Stages saved");
      return;
    }
    switch (result.reason) {
      case "invalid":
        return show({ key: sent[result.index]!.key, field: result.field, message: result.message });
      case "needs_destination": {
        // Matters arrived in a stage this save removes since the editor opened: ask where they go.
        const counts = new Map(result.stages.map((s) => [s.id, s.matters]));
        setRemoved((all) => all.map((r) => (counts.has(r.key) ? { ...r, matters: counts.get(r.key)! } : r)));
        return show({ key: result.stages[0]!.id, field: "where", message: "Choose where its matters go." });
      }
      case "not_ready":
        return show({
          key: result.id,
          field: "where",
          message: `${mattersWord(result.matters)} in ${result.stage} can't open yet: their conflicts aren't cleared or their engagement isn't signed. Choose another stage.`,
        });
      case "was_open":
        return show({
          key: result.id,
          field: "where",
          message: `${mattersWord(result.matters)} in ${result.stage} ${result.matters === 1 ? "was open before, so it closes from its own page" : "were open before, so each closes from its own page"}. Choose another stage.`,
        });
      case "changed": {
        const who = result.by ?? "Someone";
        const when = result.at ? ` ${changedAgo(new Date(result.at), new Date(), timeZone)}` : "";
        return setFailure(
          <>
            {who} saved changes to these stages{when}.{" "}
            <Button variant="link" size="sm" onClick={reload}>
              Start over from theirs
            </Button>
          </>,
        );
      }
      case "forbidden":
        return setFailure("Only the firm's owners and admins edit stages.");
      default:
        return setFailure("Couldn't save the stages. Try again.");
    }
  };

  const ready = loaded !== null && loaded !== "failed";

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
      title={`Edit stages: ${pipeline.name}`}
      description={
        pipeline.kind === "intake"
          ? "Every matter moves through these stages, left to right on the board. Open and Closed always end it."
          : `Open ${pipeline.name} matters move through these stages, left to right on the board.`
      }
      width={780}
      footer={
        <>
          <DialogClose asChild>
            <Button disabled={saving}>Cancel</Button>
          </DialogClose>
          <Button variant="primary" type="submit" form={formId} loading={saving} disabled={!ready}>
            Save
          </Button>
        </>
      }
    >
      <form id={formId} onSubmit={save} noValidate className="flex flex-col gap-3">
        {loaded === "failed" ? (
          <Callout tone="danger" action={<Button size="sm" onClick={reload}>Try again</Button>}>
            The stages didn&apos;t load.
          </Callout>
        ) : !ready ? (
          <div aria-hidden className="flex flex-col gap-2">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-9 w-full" />
            ))}
          </div>
        ) : (
          <>
            <div aria-hidden className={clsx("hidden gap-2 px-1 text-xs text-muted sm:grid", GRID)}>
              <span />
              <span>Stage</span>
              <span>Stalls after</span>
              <span>Required to enter</span>
              <span />
            </div>
            <ol aria-label="Stages" className="flex flex-col gap-1">
              {active.map((row, i) => (
                <li
                  key={row.key}
                  data-row={row.key}
                  onDragOver={(e) => {
                    if (!dragging) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "move";
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (dragging) reorder(dragging, i);
                    setDragging(null);
                  }}
                  className={clsx(
                    "grid grid-cols-[20px_minmax(0,1fr)] items-start gap-x-2 gap-y-1.5 rounded-md border px-1 py-1",
                    GRID,
                    dragging === row.key ? "border-dashed border-cta bg-cta-soft" : "border-transparent",
                  )}
                >
                  {/* Dragged by the handle; the keyboard has Move up and Move down. */}
                  <span
                    aria-hidden
                    draggable
                    title="Drag to reorder"
                    onDragStart={(e) => {
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/plain", row.key);
                      setDragging(row.key);
                    }}
                    onDragEnd={() => setDragging(null)}
                    className="flex h-8 cursor-grab items-center justify-center text-icon active:cursor-grabbing"
                  >
                    <GripVertical className="size-4" />
                  </span>
                  <StageName row={row} n={i + 1} problem={problem?.key === row.key && problem.field === "name" ? problem.message : null} onChange={(name) => edit(row.key, { name })} />
                  <div className="col-start-2 sm:col-start-auto">
                    <StallInput
                      row={row}
                      label={label(row)}
                      problem={problem?.key === row.key && problem.field === "stall" ? problem.message : null}
                      onChange={(stall) => edit(row.key, { stall })}
                    />
                  </div>
                  <div className="col-start-2 sm:col-start-auto">
                    <RequiredMenu label={label(row)} required={row.required} onChange={(required) => edit(row.key, { required })} />
                  </div>
                  <div className="col-start-2 flex items-center gap-0.5 sm:col-start-auto sm:justify-end">
                    <IconButton
                      label={`Move ${label(row)} up`}
                      data-focus="up"
                      aria-disabled={i === 0 || undefined}
                      className="size-8 aria-disabled:opacity-40"
                      onClick={() => {
                        if (reorder(row.key, i - 1)) focusField(row.key, "up");
                      }}
                    >
                      <ArrowUp className="size-4" />
                    </IconButton>
                    <IconButton
                      label={`Move ${label(row)} down`}
                      data-focus="down"
                      aria-disabled={i === active.length - 1 || undefined}
                      className="size-8 aria-disabled:opacity-40"
                      onClick={() => {
                        if (reorder(row.key, i + 1)) focusField(row.key, "down");
                      }}
                    >
                      <ArrowDown className="size-4" />
                    </IconButton>
                    <IconButton
                      label={active.length <= 1 ? "A pipeline keeps at least one stage" : `Remove ${label(row)}`}
                      aria-disabled={active.length <= 1 || undefined}
                      className="size-8 hover:text-danger aria-disabled:opacity-40"
                      onClick={() => remove(row)}
                    >
                      <Trash2 className="size-4" />
                    </IconButton>
                  </div>
                </li>
              ))}
              {ends.map((row) => (
                <li key={row.key} data-row={row.key} className={clsx("grid grid-cols-[20px_minmax(0,1fr)] items-center gap-x-2 gap-y-1.5 px-1 py-1", GRID)}>
                  <span aria-hidden className="flex h-8 items-center justify-center text-muted">
                    <Lock className="size-3.5" />
                  </span>
                  <p className="flex h-8 min-w-0 items-center gap-2 text-sm">
                    <span className="truncate font-medium text-ink">{row.name}</span>
                    <span className="shrink-0 text-xs text-muted">{row.kind === "open" ? "Always next to last" : "Always last"}</span>
                  </p>
                  <p className="col-start-2 flex h-8 items-center text-sm text-muted sm:col-start-auto">Never stalls</p>
                  <div className="col-start-2 sm:col-start-auto">
                    <RequiredMenu label={row.name} required={row.required} onChange={(required) => edit(row.key, { required })} />
                  </div>
                  <span />
                </li>
              ))}
            </ol>
            <div>
              <Button ref={addButton} variant="ghost" size="sm" onClick={add}>
                <Plus aria-hidden className="size-4" />
                Add stage
              </Button>
            </div>

            {waiting.length ? (
              <fieldset className="flex flex-col gap-2.5 rounded-md border border-line bg-surface/60 px-3 pt-1 pb-3">
                <legend className="px-1 text-sm font-medium text-ink">Where their matters go</legend>
                {waiting.map((row) => {
                  const wrong = problem?.key === row.key && problem.field === "where" ? problem.message : null;
                  const note = `${formId}-where-${row.key}-note`;
                  return (
                    <div key={row.key} className="flex flex-col gap-1.5">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 text-sm">
                        <span className="text-ink">
                          {row.saved} holds {mattersWord(row.matters)}. Move {row.matters === 1 ? "it" : "them"} to
                        </span>
                        <div className="w-48">
                          <Select
                            id={`${formId}-where-${row.key}`}
                            aria-label={`Where ${row.saved}'s matters go`}
                            aria-describedby={wrong ? note : undefined}
                            value={moves[row.key] ?? ""}
                            onValueChange={(to) => {
                              setMoves((all) => ({ ...all, [row.key]: to }));
                              if (problem?.key === row.key) setProblem(null);
                            }}
                            options={destinations.map((d) => ({ value: d.key, label: d.name.trim() || "Unnamed stage" }))}
                            placeholder="Choose a stage"
                            invalid={Boolean(wrong)}
                          />
                        </div>
                        <Button variant="link" size="sm" onClick={() => keep(row)}>
                          Keep {row.saved}
                        </Button>
                      </div>
                      {wrong ? (
                        <p id={note} className="text-xs text-danger">
                          {wrong}
                        </p>
                      ) : null}
                    </div>
                  );
                })}
              </fieldset>
            ) : null}

            {failure ? (
              <p role="alert" className="text-sm text-danger">
                {failure}
              </p>
            ) : null}
          </>
        )}
      </form>
    </Dialog>
  );
}

function StageName({ row, n, problem, onChange }: { row: Row; n: number; problem: string | null; onChange: (name: string) => void }) {
  const note = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <Input
        data-focus="name"
        aria-label={`Name of stage ${n}`}
        aria-invalid={problem ? true : undefined}
        aria-describedby={problem ? note : undefined}
        value={row.name}
        maxLength={80}
        placeholder="Stage name"
        onChange={(e) => onChange(e.target.value)}
      />
      {problem ? (
        <p id={note} className="text-xs text-danger">
          {problem}
        </p>
      ) : null}
    </div>
  );
}

/** How many days a matter may sit in the stage before its card says it has stalled. Empty is never. */
function StallInput({ row, label, problem, onChange }: { row: Row; label: string; problem: string | null; onChange: (stall: string) => void }) {
  const note = useId();
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-1.5">
        <Input
          data-focus="stall"
          type="number"
          inputMode="numeric"
          min={1}
          max={365}
          step={1}
          aria-label={`Days before ${label} stalls`}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? note : undefined}
          placeholder="Never"
          value={row.stall}
          onChange={(e) => onChange(e.target.value)}
          className="w-[4.75rem] tabular-nums"
        />
        <span aria-hidden className="text-sm text-muted">
          days
        </span>
      </div>
      {problem ? (
        <p id={note} className="text-xs text-danger">
          {problem}
        </p>
      ) : null}
    </div>
  );
}

/** What a matter needs before it moves into the stage: none, some or all of the five. */
function RequiredMenu({ label, required, onChange }: { label: string; required: RequirableProperty[]; onChange: (required: RequirableProperty[]) => void }) {
  const names = REQUIRABLE_PROPERTIES.filter((p) => required.includes(p.value)).map((p) => p.label);
  const summary = names.length ? names.join(", ") : "None";
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        aria-label={`${label} requires: ${summary}`}
        className="flex h-8 w-full min-w-0 items-center justify-between gap-1.5 rounded-md border border-line-strong bg-card px-2.5 text-left text-sm shadow-button transition-colors hover:bg-surface data-[state=open]:bg-surface"
      >
        <span className={clsx("truncate", names.length ? "text-ink" : "text-muted")}>{summary}</span>
        <ChevronDown aria-hidden className="size-3.5 shrink-0 text-icon" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        {/* Above the dialog it opens from. */}
        <DropdownMenu.Content
          align="start"
          sideOffset={4}
          collisionPadding={8}
          className="z-[var(--z-float)] w-56 rounded-lg bg-card p-1 text-sm text-ink shadow-float animate-rise outline-none"
        >
          {REQUIRABLE_PROPERTIES.map((p) => (
            <DropdownMenu.CheckboxItem
              key={p.value}
              checked={required.includes(p.value)}
              // Several can be picked: the menu stays open.
              onSelect={(e) => e.preventDefault()}
              onCheckedChange={(on) => {
                const next = on ? [...required, p.value] : required.filter((r) => r !== p.value);
                onChange(REQUIRABLE_PROPERTIES.map((x) => x.value).filter((v) => next.includes(v)));
              }}
              className={clsx(menuItem, "relative pl-8")}
            >
              <span className="absolute left-2 flex size-4 items-center justify-center">
                <DropdownMenu.ItemIndicator>
                  <Check aria-hidden className="size-4 text-cta" />
                </DropdownMenu.ItemIndicator>
              </span>
              {p.label}
            </DropdownMenu.CheckboxItem>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
