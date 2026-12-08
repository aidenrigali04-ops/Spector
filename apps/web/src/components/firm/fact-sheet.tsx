"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  addFactAction,
  deleteFactAction,
  updateFactAction,
} from "@/app/(paper)/(app)/matters/[id]/actions";
import { Button, fieldClass, Input, Textarea } from "@/components/ui";
import { cn } from "@/lib/cn";
import {
  ADD_FACT_COPY,
  DELETE_FACT_COPY,
  deleteFactLabel,
  EDIT_FACT_COPY,
  FACT_FAILED_COPY,
  FACT_FIELD_LABELS,
  FACT_KIND_LABELS,
  FACT_KINDS,
  FACT_SHEET_EMPTY_COPY,
  FACT_SHEET_HEADING,
  PROPOSAL_ADDED_COPY,
  type FactKind,
} from "@/lib/fact-sheet-copy";
import { ROW, ROW_ITEM, RowCard, SectionHeading } from "./firm-body";
import { FieldError, LABEL, type FormState } from "./form-bits";
import { useGuardedForm } from "./guarded-form";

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

/** What the fact sheet's live region says after a change; "Added to the fact sheet" is shared with chat. */
export const FACT_CHANGED_COPY = "Changed on the fact sheet";
export const FACT_REMOVED_COPY = "Removed from the fact sheet";

type Action = (prev: FormState, data: FormData) => Promise<FormState>;

/** The fact sheet's forms: guarded, answering FACT_FAILED_COPY when the action throws. */
const useFactForm = (run: Action, onDone: (form: HTMLFormElement) => void) =>
  useGuardedForm(run, FACT_FAILED_COPY, onDone);

/** Label, Value and Type, with each field's error under it. */
function FactFields({
  fact,
  state,
  idPrefix,
}: {
  fact?: FactSheetRow;
  state: FormState;
  idPrefix: string;
}) {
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
        <select
          id={`${idPrefix}-kind`}
          name="kind"
          defaultValue={fact?.kind ?? "party"}
          className={cn(fieldClass, "h-11 px-3")}
        >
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
function FactItem({
  matterId,
  fact,
  announce,
  onRemoved,
}: {
  matterId: string;
  fact: FactSheetRow;
  announce: (text: string) => void;
  onRemoved: (id: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);
  const idPrefix = `fact-${useId()}`;
  const close = () => {
    setEditing(false);
    requestAnimationFrame(() => editButton.current?.focus());
  };
  const edit = useFactForm(updateFactAction, () => {
    close();
    announce(FACT_CHANGED_COPY);
  });
  const remove = useFactForm(deleteFactAction, () => {
    announce(FACT_REMOVED_COPY);
    onRemoved(fact.id);
  });
  const otherError = edit.state && !edit.state.field ? edit.state.error : remove.state?.error;

  return (
    <li className={cn("flex flex-col gap-3", ROW_ITEM, ROW)}>
      {editing ? (
        <form
          onSubmit={edit.onSubmit}
          className="flex flex-col gap-4"
          aria-label={`${EDIT_FACT_COPY} ${fact.label}`}
        >
          <input type="hidden" name="factId" value={fact.id} />
          <input type="hidden" name="matterId" value={matterId} />
          <FactFields fact={fact} state={edit.state} idPrefix={idPrefix} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="secondary" size="sm" disabled={edit.pending}>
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
            <span className="text-sm font-medium break-words">{fact.label}</span>
            <span className="text-sm break-words">{fact.value}</span>
            <span className="text-xs text-muted">{FACT_KIND_LABELS[fact.kind]}</span>
            {fact.sourceQuote ? (
              <span className="text-xs break-words text-muted">
                {QUOTED_WHEN_APPROVED}: “{fact.sourceQuote}”
              </span>
            ) : null}
          </div>
          <div className="flex shrink-0 flex-wrap gap-1 sm:-mr-2">
            <Button
              ref={editButton}
              data-fact-edit={fact.id}
              variant="ghost"
              size="sm"
              aria-label={`${EDIT_FACT_COPY} ${fact.label}`}
              onClick={() => setEditing(true)}
            >
              {EDIT_FACT_COPY}
            </Button>
            <form onSubmit={remove.onSubmit}>
              <input type="hidden" name="factId" value={fact.id} />
              <input type="hidden" name="matterId" value={matterId} />
              <Button
                type="submit"
                variant="ghost"
                size="sm"
                disabled={remove.pending}
                aria-label={deleteFactLabel(fact.label)}
              >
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
export function FactSheet({
  matterId,
  facts,
}: {
  matterId: string;
  facts: readonly FactSheetRow[];
}) {
  const [announcement, setAnnouncement] = useState("");
  const add = useFactForm(addFactAction, (form) => {
    form.reset();
    setAnnouncement(PROPOSAL_ADDED_COPY);
  });
  const idPrefix = `fact-new-${useId()}`;
  const section = useRef<HTMLElement>(null);
  // After a delete, once the page has the new list: focus the next fact's Edit (else the one before), or Label.
  const focusAfter = useRef<{ removed: string; next: string | null } | null>(null);
  function removed(id: string) {
    const at = facts.findIndex((f) => f.id === id);
    focusAfter.current = { removed: id, next: (facts[at + 1] ?? facts[at - 1])?.id ?? null };
  }
  useEffect(() => {
    const pending = focusAfter.current;
    if (!pending || facts.some((f) => f.id === pending.removed)) return;
    focusAfter.current = null;
    const root = section.current;
    const next =
      pending.next === null
        ? null
        : root?.querySelector<HTMLElement>(`[data-fact-edit="${CSS.escape(pending.next)}"]`);
    (next ?? root?.querySelector<HTMLElement>(`#${CSS.escape(`${idPrefix}-label`)}`))?.focus();
  }, [facts, idPrefix]);
  return (
    <section ref={section} aria-labelledby="matter-facts" className="flex flex-col gap-3">
      <SectionHeading id="matter-facts">{FACT_SHEET_HEADING}</SectionHeading>
      {facts.length === 0 ? (
        <p className="text-base">{FACT_SHEET_EMPTY_COPY}</p>
      ) : (
        <RowCard>
          {facts.map((f) => (
            <FactItem
              key={f.id}
              matterId={matterId}
              fact={f}
              announce={setAnnouncement}
              onRemoved={removed}
            />
          ))}
        </RowCard>
      )}
      <form onSubmit={add.onSubmit} aria-label={ADD_FACT_COPY} className="flex flex-col gap-4 pt-2">
        <input type="hidden" name="matterId" value={matterId} />
        <FactFields state={add.state} idPrefix={idPrefix} />
        {add.state && !add.state.field ? (
          <FieldError id={`${idPrefix}-error`}>{add.state.error}</FieldError>
        ) : null}
        <div>
          <Button
            type="submit"
            variant="secondary"
            size="lg"
            className="px-4 text-sm"
            disabled={add.pending}
          >
            {ADD_FACT_COPY}
          </Button>
        </div>
      </form>
      {/* Polite, and always present, so each change is announced when it fills. */}
      <p role="status" className="sr-only">
        {announcement}
      </p>
    </section>
  );
}
