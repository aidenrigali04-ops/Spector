"use client";

import { startTransition, useActionState, useId, useRef, useState, type FormEvent } from "react";
import { addFactAction, deleteFactAction, updateFactAction } from "@/app/matters/[id]/actions";
import { Button } from "@/components/ui/button";
import { FIELD_CLASSES, Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/cn";
import {
  ADD_FACT_COPY,
  DELETE_FACT_COPY,
  deleteFactLabel,
  EDIT_FACT_COPY,
  FACT_FIELD_LABELS,
  FACT_KIND_LABELS,
  FACT_KINDS,
  FACT_SHEET_EMPTY_COPY,
  FACT_SHEET_HEADING,
  type FactKind,
} from "@/lib/fact-sheet-copy";
import { ROW, ROW_ITEM, RowCard, SectionHeading } from "./firm-body";
import { FieldError, LABEL, type FormState } from "./form-bits";

/** A fact as the browser gets it. */
export interface FactSheetRow {
  id: string;
  kind: FactKind;
  label: string;
  value: string;
  /** The document text Spector quoted when someone approved its proposal; not checked against the document since. */
  sourceQuote: string | null;
}

/** Where a proposal's quote is shown: it was quoted when the fact was approved, not verified document text. */
export const QUOTED_WHEN_APPROVED = "Quoted when approved";

type Action = (prev: FormState, data: FormData) => Promise<FormState>;

/**
 * A form for a server action that keeps what was typed when the action answers an error (a form `action`
 * would reset it), and calls `onDone` when it succeeds.
 */
function useFactForm(run: Action, onDone: (form: HTMLFormElement) => void) {
  const [state, dispatch, pending] = useActionState(async (prev: FormState, sent: { data: FormData; form: HTMLFormElement }) => {
    const answer = await run(prev, sent.data);
    if (!answer) onDone(sent.form);
    return answer;
  }, undefined);
  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    const form = e.currentTarget;
    const data = new FormData(form);
    startTransition(() => dispatch({ data, form }));
  }
  return { state, pending, onSubmit };
}

/** Label, Value and Type, with each field's error under it. */
function FactFields({ fact, state, idPrefix }: { fact?: FactSheetRow; state: FormState; idPrefix: string }) {
  const labelError = state?.field === "label" ? state.error : undefined;
  const valueError = state?.field === "value" ? state.error : undefined;
  return (
    <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_12rem]">
      <div className="flex flex-col gap-2">
        <label htmlFor={`${idPrefix}-label`} className={LABEL}>
          {FACT_FIELD_LABELS.label}
        </label>
        <Input
          id={`${idPrefix}-label`}
          name="label"
          maxLength={120}
          autoComplete="off"
          defaultValue={fact?.label}
          invalid={Boolean(labelError)}
          aria-describedby={labelError ? `${idPrefix}-label-error` : undefined}
        />
        {labelError ? <FieldError id={`${idPrefix}-label-error`}>{labelError}</FieldError> : null}
      </div>
      <div className="flex flex-col gap-2">
        <label htmlFor={`${idPrefix}-kind`} className={LABEL}>
          {FACT_FIELD_LABELS.kind}
        </label>
        <select id={`${idPrefix}-kind`} name="kind" defaultValue={fact?.kind ?? "party"} className={cn(FIELD_CLASSES, "h-11 px-3")}>
          {FACT_KINDS.map((k) => (
            <option key={k} value={k}>
              {FACT_KIND_LABELS[k]}
            </option>
          ))}
        </select>
      </div>
      <div className="flex flex-col gap-2 sm:col-span-2">
        <label htmlFor={`${idPrefix}-value`} className={LABEL}>
          {FACT_FIELD_LABELS.value}
        </label>
        <Textarea
          id={`${idPrefix}-value`}
          name="value"
          rows={2}
          maxLength={1000}
          defaultValue={fact?.value}
          invalid={Boolean(valueError)}
          aria-describedby={valueError ? `${idPrefix}-value-error` : undefined}
        />
        {valueError ? <FieldError id={`${idPrefix}-value-error`}>{valueError}</FieldError> : null}
      </div>
    </div>
  );
}

/** One fact: its label, value and type, with Edit and Delete; Edit turns the row into its form. */
function FactItem({ matterId, fact }: { matterId: string; fact: FactSheetRow }) {
  const [editing, setEditing] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);
  const idPrefix = `fact-${useId()}`;
  const close = () => {
    setEditing(false);
    requestAnimationFrame(() => editButton.current?.focus());
  };
  const edit = useFactForm(updateFactAction, close);
  const [deleted, deleteAction, deleting] = useActionState(deleteFactAction, undefined);
  const otherError = edit.state && !edit.state.field ? edit.state.error : deleted?.error;

  return (
    <li className={cn("flex flex-col gap-3", ROW_ITEM, ROW)}>
      {editing ? (
        <form onSubmit={edit.onSubmit} className="flex flex-col gap-4" aria-label={`${EDIT_FACT_COPY} ${fact.label}`}>
          <input type="hidden" name="factId" value={fact.id} />
          <input type="hidden" name="matterId" value={matterId} />
          <FactFields fact={fact} state={edit.state} idPrefix={idPrefix} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="outline" size="sm" disabled={edit.pending}>
              Save
            </Button>
            <Button type="button" variant="ghost" size="sm" disabled={edit.pending} onClick={close}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
          <div className="flex min-w-0 flex-col gap-1">
            <span className="text-small font-medium break-words">{fact.label}</span>
            <span className="text-small break-words">{fact.value}</span>
            <span className="text-caption text-muted-foreground">{FACT_KIND_LABELS[fact.kind]}</span>
            {fact.sourceQuote ? (
              <span className="text-caption break-words text-muted-foreground">
                {QUOTED_WHEN_APPROVED}: “{fact.sourceQuote}”
              </span>
            ) : null}
          </div>
          <div className="flex shrink-0 flex-wrap gap-1 sm:-mr-2">
            <Button ref={editButton} variant="ghost" size="sm" aria-label={`${EDIT_FACT_COPY} ${fact.label}`} onClick={() => setEditing(true)}>
              {EDIT_FACT_COPY}
            </Button>
            <form action={deleteAction}>
              <input type="hidden" name="factId" value={fact.id} />
              <input type="hidden" name="matterId" value={matterId} />
              <Button type="submit" variant="ghost" size="sm" disabled={deleting} aria-label={deleteFactLabel(fact.label)}>
                {DELETE_FACT_COPY}
              </Button>
            </form>
          </div>
        </div>
      )}
      {otherError ? <FieldError id={`${idPrefix}-error`}>{otherError}</FieldError> : null}
    </li>
  );
}

/**
 * The matter's fact sheet (C5), the matter page's first section: what the team has agreed about the matter
 * (parties, court, key dates), each approved by a person. Anyone who can read the matter may add, edit or
 * delete a fact; the database decides.
 */
export function FactSheet({ matterId, facts }: { matterId: string; facts: readonly FactSheetRow[] }) {
  const add = useFactForm(addFactAction, (form) => form.reset());
  const idPrefix = `fact-new-${useId()}`;
  return (
    <section aria-labelledby="matter-facts" className="flex flex-col gap-3">
      <SectionHeading id="matter-facts">{FACT_SHEET_HEADING}</SectionHeading>
      {facts.length === 0 ? (
        <p className="text-body">{FACT_SHEET_EMPTY_COPY}</p>
      ) : (
        <RowCard>
          {facts.map((f) => (
            <FactItem key={f.id} matterId={matterId} fact={f} />
          ))}
        </RowCard>
      )}
      <form onSubmit={add.onSubmit} aria-label={ADD_FACT_COPY} className="flex flex-col gap-4 pt-2">
        <input type="hidden" name="matterId" value={matterId} />
        <FactFields state={add.state} idPrefix={idPrefix} />
        {add.state && !add.state.field ? <FieldError id={`${idPrefix}-error`}>{add.state.error}</FieldError> : null}
        <div>
          <Button type="submit" variant="outline" size="lg" className="px-4 text-small" disabled={add.pending}>
            {ADD_FACT_COPY}
          </Button>
        </div>
      </form>
    </section>
  );
}
