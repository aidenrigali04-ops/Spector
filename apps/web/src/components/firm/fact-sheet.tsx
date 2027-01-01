"use client";

import { useEffect, useId, useRef, useState } from "react";
import {
  addFactAction,
  classifyFactAction,
  correctFactAction,
  retireFactAction,
} from "@/app/(paper)/(app)/matters/[id]/actions";
import { Button, fieldClass, Input, Textarea } from "@/components/ui";
import { cn } from "@/lib/cn";
import {
  ADD_FACT_COPY,
  ADD_SOURCE_COPY,
  CHANGE_LABEL_COPY,
  CHANGE_SOURCE_COPY,
  EDIT_FACT_COPY,
  FACT_CAUSE_WORDS,
  FACT_FAILED_COPY,
  FACT_FIELD_LABELS,
  FACT_HISTORY_COPY,
  FACT_LABEL_FIELD,
  FACT_LABEL_HELP,
  FACT_LABEL_WORDS,
  FACT_LABELS,
  FACT_REASON_FIELD,
  RESTORE_FACT_COPY,
  RETIRE_FACT_COPY,
  RETIRED_FACTS_HEADING,
  RETIRED_FACTS_NOTE,
  FACT_KIND_LABELS,
  FACT_KINDS,
  FACT_SHEET_EMPTY_COPY,
  FACT_SHEET_HEADING,
  PROPOSAL_ADDED_COPY,
  type FactKind,
  type FactLabel,
} from "@/lib/fact-sheet-copy";
import type { FactRecordSource } from "@/lib/fact-source";
import { FactSourceDialog, FactSourceLine } from "./fact-source";
import { ROW, ROW_ITEM, RowCard, SectionHeading } from "./firm-body";
import { FieldError, LABEL, type FormState } from "./form-bits";
import { useGuardedForm } from "./guarded-form";

/** A fact as the browser gets it. */
export interface FactSheetRow {
  id: string;
  kind: FactKind;
  label: string;
  value: string;
  /**
   * The document text Spector quoted when someone approved its proposal, not checked against the document since; or, with
   * `record`, the words of its passage, copied from the page.
   */
  sourceQuote: string | null;
  /** The passage of the matter's records it's linked to, and the page to start from when it's changed. */
  record: (FactRecordSource & { at: { fileId: string; pageNo: number } | null }) | null;
  /** It came with its source (a chat, a check, a case, a document's words), so no passage is linked to it. */
  keepsSource: boolean;
  /** Its newest version: every change names it, so two people can't overwrite each other. */
  versionId: string;
  classification: FactLabel;
  /** Every version, oldest first. */
  history: readonly FactHistoryRow[];
}

/** One version of a fact, as the history shows it. */
export interface FactHistoryRow {
  id: string;
  cause: keyof typeof FACT_CAUSE_WORDS;
  /** Who made it; null for a fact from before history was kept. */
  byName: string | null;
  /** The day, already in the firm's time zone. */
  when: string;
  reason: string | null;
  label: string;
  value: string;
  classification: FactLabel;
  /** The passage this version was linked to: "Inspection.pdf, p. 2". */
  source: string | null;
}

/** Where a proposal's quote is shown: it was quoted when the fact was approved, not verified document text. */
export const QUOTED_WHEN_APPROVED = "Quoted when approved";

/** What the fact sheet's live region says after a change; "Added to the fact sheet" is shared with chat. */
export const FACT_CHANGED_COPY = "Changed on the fact sheet";
export const FACT_RETIRED_COPY = "Retired from the fact sheet";
export const FACT_RESTORED_COPY = "Restored to the fact sheet";
export const FACT_LABELLED_COPY = "Basis changed on the fact sheet";
export const FACT_SOURCED_COPY = "Source linked to the fact";
export const FACT_UNSOURCED_COPY = "Source taken off the fact";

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

/** The hidden fields every change carries, and its reason. */
function ChangeFields({
  matterId,
  fact,
  state,
  idPrefix,
}: {
  matterId: string;
  fact: FactSheetRow;
  state: FormState;
  idPrefix: string;
}) {
  // The version the form was opened on, not the newest: after a conflict the page shows someone else's version, and
  // saving again must conflict again until the member has closed the form and seen it.
  const [opened] = useState(fact.versionId);
  const error = state?.field === "reason" ? state.error : undefined;
  return (
    <div className="flex flex-col gap-2">
      <input type="hidden" name="factId" value={fact.id} />
      <input type="hidden" name="matterId" value={matterId} />
      <input type="hidden" name="expectedVersion" value={opened} />
      <label htmlFor={`${idPrefix}-reason`} className={LABEL}>
        {FACT_REASON_FIELD}
      </label>
      <Input
        id={`${idPrefix}-reason`}
        name="reason"
        maxLength={300}
        autoComplete="off"
        invalid={Boolean(error)}
        aria-describedby={error ? `${idPrefix}-reason-error` : undefined}
      />
      {error ? <FieldError id={`${idPrefix}-reason-error`}>{error}</FieldError> : null}
    </div>
  );
}

/** The label picker, with what each label means. */
function LabelPicker({
  id,
  labels,
  defaultValue,
}: {
  id: string;
  labels: readonly FactLabel[];
  defaultValue: FactLabel;
}) {
  const [value, setValue] = useState<FactLabel>(defaultValue);
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className={LABEL}>
        {FACT_LABEL_FIELD}
      </label>
      <select
        id={id}
        name="classification"
        value={value}
        onChange={(e) => setValue(e.target.value as FactLabel)}
        aria-describedby={`${id}-help`}
        className={cn(fieldClass, "h-11 px-3 sm:max-w-xs")}
      >
        {labels.map((l) => (
          <option key={l} value={l}>
            {FACT_LABEL_WORDS[l]}
          </option>
        ))}
      </select>
      <p id={`${id}-help`} className="text-xs text-muted">
        {FACT_LABEL_HELP[value]}
      </p>
    </div>
  );
}

/** A fact's versions, newest first: who changed what, when and why. */
function FactHistory({ fact }: { fact: FactSheetRow }) {
  return (
    <details className="text-xs text-muted">
      <summary className="cursor-pointer">
        {FACT_HISTORY_COPY} ({fact.history.length})
      </summary>
      <ol className="mt-2 flex flex-col gap-2">
        {fact.history.toReversed().map((v, i, all) => {
          const before = all[i + 1];
          const moved = before !== undefined && (before.value !== v.value || before.label !== v.label);
          return (
            <li key={v.id} className="flex flex-col gap-0.5 break-words">
              <span>
                {FACT_CAUSE_WORDS[v.cause]}
                {v.byName === null ? "" : ` by ${v.byName || "a member"}`} on {v.when}
                {v.cause === "classified" || v.cause === "created"
                  ? ` as ${FACT_LABEL_WORDS[v.classification]}`
                  : ""}
              </span>
              {moved || before === undefined ? (
                <span>
                  {v.label}: {v.value}
                </span>
              ) : null}
              {v.cause === "sourced" && v.source ? <span>{v.source}</span> : null}
              {v.reason ? <span>Reason: {v.reason}</span> : null}
            </li>
          );
        })}
      </ol>
    </details>
  );
}

type Mode = "edit" | "label" | "source" | "retire" | null;

/** One fact: its label, value, type and what kind of statement it is, with its changes and its history. */
function FactItem({
  matterId,
  fact,
  readOnly,
  announce,
  onRemoved,
}: {
  matterId: string;
  fact: FactSheetRow;
  readOnly: boolean;
  announce: (text: string) => void;
  onRemoved: (id: string) => void;
}) {
  const [mode, setMode] = useState<Mode>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const idPrefix = `fact-${useId()}`;
  const close = () => {
    setMode(null);
    requestAnimationFrame(() => editButton.current?.focus());
  };
  const edit = useFactForm(correctFactAction, () => {
    close();
    announce(FACT_CHANGED_COPY);
  });
  const label = useFactForm(classifyFactAction, () => {
    close();
    announce(FACT_LABELLED_COPY);
  });
  const retire = useFactForm(retireFactAction, () => {
    announce(FACT_RETIRED_COPY);
    onRemoved(fact.id);
  });
  const open = mode === "edit" ? edit : mode === "label" ? label : mode === "retire" ? retire : null;
  const otherError = open?.state && !open.state.field ? open.state.error : undefined;
  const sourceCopy = fact.record ? CHANGE_SOURCE_COPY : ADD_SOURCE_COPY;
  const buttons = (
    <div className="flex flex-wrap gap-2">
      <Button type="submit" variant="secondary" size="sm" disabled={open?.pending}>
        {mode === "retire" ? RETIRE_FACT_COPY : "Save"}
      </Button>
      <Button type="button" variant="ghost" size="sm" disabled={open?.pending} onClick={close}>
        Cancel
      </Button>
    </div>
  );

  return (
    <li className={cn("flex flex-col gap-3", ROW_ITEM, ROW)}>
      {mode === "edit" ? (
        <form
          onSubmit={edit.onSubmit}
          className="flex flex-col gap-4"
          aria-label={`${EDIT_FACT_COPY} ${fact.label}`}
        >
          <FactFields fact={fact} state={edit.state} idPrefix={idPrefix} />
          <ChangeFields matterId={matterId} fact={fact} state={edit.state} idPrefix={idPrefix} />
          {buttons}
        </form>
      ) : (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
          <div className="flex min-w-0 flex-col gap-1">
            <span className="text-sm font-medium break-words">{fact.label}</span>
            <span className="text-sm break-words">{fact.value}</span>
            <span className="text-xs text-muted">
              {FACT_KIND_LABELS[fact.kind]} · {FACT_LABEL_WORDS[fact.classification]}
            </span>
            {fact.record ? (
              <FactSourceLine source={fact.record} quote={fact.sourceQuote} />
            ) : fact.sourceQuote ? (
              <span className="text-xs break-words text-muted">
                {QUOTED_WHEN_APPROVED}: “{fact.sourceQuote}”
              </span>
            ) : null}
            <FactHistory fact={fact} />
          </div>
          {readOnly ? null : <div className="flex shrink-0 flex-wrap gap-1 sm:-mr-2">
            <Button
              ref={editButton}
              data-fact-edit={fact.id}
              variant="ghost"
              size="sm"
              aria-label={`${EDIT_FACT_COPY} ${fact.label}`}
              onClick={() => setMode("edit")}
            >
              {EDIT_FACT_COPY}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              aria-label={`${CHANGE_LABEL_COPY}: ${fact.label}`}
              onClick={() => setMode("label")}
            >
              {CHANGE_LABEL_COPY}
            </Button>
            {fact.keepsSource ? null : (
              <Button
                variant="ghost"
                size="sm"
                aria-label={`${sourceCopy}: ${fact.label}`}
                onClick={() => setMode("source")}
              >
                {sourceCopy}
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              aria-label={`${RETIRE_FACT_COPY} ${fact.label}`}
              onClick={() => setMode("retire")}
            >
              {RETIRE_FACT_COPY}
            </Button>
          </div>}
        </div>
      )}
      {mode === "label" ? (
        <form
          onSubmit={label.onSubmit}
          className="flex flex-col gap-4"
          aria-label={`${CHANGE_LABEL_COPY}: ${fact.label}`}
        >
          <LabelPicker
            id={`${idPrefix}-classification`}
            labels={FACT_LABELS}
            defaultValue={fact.classification}
          />
          <ChangeFields matterId={matterId} fact={fact} state={label.state} idPrefix={idPrefix} />
          {buttons}
        </form>
      ) : null}
      {mode === "source" ? (
        <FactSourceDialog
          matterId={matterId}
          fact={fact}
          linked={fact.record !== null}
          from={fact.record?.at ?? null}
          onClose={() => setMode(null)}
          onDone={(change) => {
            setMode(null);
            announce(change === "linked" ? FACT_SOURCED_COPY : FACT_UNSOURCED_COPY);
          }}
        />
      ) : null}
      {mode === "retire" ? (
        <form
          onSubmit={retire.onSubmit}
          className="flex flex-col gap-4"
          aria-label={`${RETIRE_FACT_COPY} ${fact.label}`}
        >
          <input type="hidden" name="retired" value="true" />
          <ChangeFields matterId={matterId} fact={fact} state={retire.state} idPrefix={idPrefix} />
          {buttons}
        </form>
      ) : null}
      {otherError ? <FieldError id={`${idPrefix}-error`}>{otherError}</FieldError> : null}
    </li>
  );
}

/** A retired fact: what it said and its history, with Restore. */
function RetiredItem({
  matterId,
  fact,
  readOnly,
  announce,
}: {
  matterId: string;
  fact: FactSheetRow;
  readOnly: boolean;
  announce: (text: string) => void;
}) {
  const [restoring, setRestoring] = useState(false);
  const idPrefix = `fact-${useId()}`;
  const restore = useFactForm(retireFactAction, () => announce(FACT_RESTORED_COPY));
  const otherError = restore.state && !restore.state.field ? restore.state.error : undefined;
  return (
    <li className={cn("flex flex-col gap-3", ROW_ITEM, ROW)}>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="text-sm font-medium break-words">{fact.label}</span>
          <span className="text-sm break-words">{fact.value}</span>
          <span className="text-xs text-muted">
            {FACT_KIND_LABELS[fact.kind]} · {FACT_LABEL_WORDS[fact.classification]}
          </span>
          <FactHistory fact={fact} />
        </div>
        {restoring || readOnly ? null : (
          <Button
            variant="ghost"
            size="sm"
            className="shrink-0 sm:-mr-2"
            aria-label={`${RESTORE_FACT_COPY} ${fact.label}`}
            onClick={() => setRestoring(true)}
          >
            {RESTORE_FACT_COPY}
          </Button>
        )}
      </div>
      {restoring ? (
        <form
          onSubmit={restore.onSubmit}
          className="flex flex-col gap-4"
          aria-label={`${RESTORE_FACT_COPY} ${fact.label}`}
        >
          <input type="hidden" name="retired" value="false" />
          <ChangeFields matterId={matterId} fact={fact} state={restore.state} idPrefix={idPrefix} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="secondary" size="sm" disabled={restore.pending}>
              {RESTORE_FACT_COPY}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={restore.pending}
              onClick={() => setRestoring(false)}
            >
              Cancel
            </Button>
          </div>
        </form>
      ) : null}
      {otherError ? <FieldError id={`${idPrefix}-error`}>{otherError}</FieldError> : null}
    </li>
  );
}

/**
 * The matter's fact sheet (C5), the matter page's first section: what the team has agreed about the matter
 * (parties, court, key dates), each added by a person and labelled for what kind of statement it is. Anyone who can
 * work on the matter may add, correct, label or retire a fact; the database decides, and keeps every version. Read-only
 * for whoever it was shared with to view.
 */
export function FactSheet({
  matterId,
  facts,
  retired = [],
  readOnly = false,
}: {
  matterId: string;
  facts: readonly FactSheetRow[];
  readOnly?: boolean;
  /** Facts taken off the sheet, kept with their history. */
  retired?: readonly FactSheetRow[];
}) {
  const [announcement, setAnnouncement] = useState("");
  // The basis picker starts over with each new fact: the next one is never quietly given the last one's basis.
  const [added, setAdded] = useState(0);
  const add = useFactForm(addFactAction, (form) => {
    form.reset();
    setAdded((n) => n + 1);
    setAnnouncement(PROPOSAL_ADDED_COPY);
  });
  const idPrefix = `fact-new-${useId()}`;
  const section = useRef<HTMLElement>(null);
  // After a fact is retired, once the page has the new list: focus the next fact's Edit (else the one before), or Label.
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
              readOnly={readOnly}
              announce={setAnnouncement}
              onRemoved={removed}
            />
          ))}
        </RowCard>
      )}
      {readOnly ? null : <form onSubmit={add.onSubmit} aria-label={ADD_FACT_COPY} className="flex flex-col gap-4 pt-2">
        <input type="hidden" name="matterId" value={matterId} />
        <FactFields state={add.state} idPrefix={idPrefix} />
        <LabelPicker
          key={added}
          id={`${idPrefix}-classification`}
          labels={FACT_LABELS.filter((l) => l !== "verified")}
          defaultValue="unresolved"
        />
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
      </form>}
      {retired.length > 0 ? (
        <details className="flex flex-col gap-3">
          <summary className="cursor-pointer text-sm">
            {RETIRED_FACTS_HEADING} ({retired.length})
          </summary>
          <p className="py-2 text-sm text-muted">{RETIRED_FACTS_NOTE}</p>
          <RowCard>
            {retired.map((f) => (
              <RetiredItem key={f.id} matterId={matterId} fact={f} readOnly={readOnly} announce={setAnnouncement} />
            ))}
          </RowCard>
        </details>
      ) : null}
      {/* Polite, and always present, so each change is announced when it fills. */}
      <p role="status" className="sr-only">
        {announcement}
      </p>
    </section>
  );
}
