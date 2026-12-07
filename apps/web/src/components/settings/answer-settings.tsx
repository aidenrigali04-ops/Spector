"use client";

import { startTransition, useActionState, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { deleteMemoryAction, savePreferencesAction, type RememberedItem } from "@/app/(modules)/settings/actions";
import { FieldError, LABEL, type FormState } from "@/components/firm/form-bits";
import { SignInActions, signInToUse } from "@/components/shell/sign-in-prompt";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  ANSWERS_DESCRIPTION,
  ANSWER_LENGTH_LABEL,
  ANSWER_LENGTH_OPTIONS,
  ANSWERS_HEADING,
  CITATION_STYLE_LABEL,
  CITATION_STYLE_OPTIONS,
  DEFAULT_JURISDICTION_HINT,
  DEFAULT_JURISDICTION_LABEL,
  DELETE_MEMORY_COPY,
  JURISDICTION_COUNT_FROM,
  JURISDICTION_MAX,
  JURISDICTION_TOO_LONG,
  jurisdictionCount,
  MEMORY_DELETED_COPY,
  MEMORY_FAILED_COPY,
  PREFERENCES_FAILED_COPY,
  PREFERENCES_SAVED_COPY,
  REMEMBERED_DESCRIPTION,
  REMEMBERED_EMPTY_COPY,
  REMEMBERED_HEADING,
  SAVE_COPY,
} from "@/lib/answer-settings-copy";
import { cn } from "@/lib/cn";
import { RadioOptions, Section, type Option } from "./settings-form";

type AnswerLength = keyof typeof ANSWER_LENGTH_OPTIONS;
type CitationStyle = keyof typeof CITATION_STYLE_OPTIONS;

/** The member's answer preferences as Settings gets them (`@spector/db`'s `Preferences`). */
export interface AnswerPreferences {
  answerLength: AnswerLength;
  defaultJurisdiction: string | null;
  citationStyle: CitationStyle;
}

type Action = (prev: FormState, data: FormData) => Promise<FormState>;

const options = <T extends string>(labels: Record<T, string>): Option<T>[] =>
  (Object.keys(labels) as T[]).map((value) => ({ value, label: labels[value] }));
const LENGTHS = options(ANSWER_LENGTH_OPTIONS);
const STYLES = options(CITATION_STYLE_OPTIONS);

/**
 * A form for a server action: one submit at a time (a ref, set before React re-renders the button off), a
 * thrown action answers `failed` in place rather than reaching the page's error boundary, and `onDone`
 * runs on success.
 */
function useGuardedForm(run: Action, failed: string, onDone: () => void) {
  const inFlight = useRef(false);
  const [state, dispatch, pending] = useActionState(async (prev: FormState, data: FormData) => {
    let answer: FormState;
    try {
      answer = await run(prev, data);
    } catch {
      answer = { error: failed };
    }
    inFlight.current = false;
    if (!answer) onDone();
    return answer;
  }, undefined);
  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (inFlight.current) return;
    inFlight.current = true;
    const data = new FormData(e.currentTarget);
    startTransition(() => dispatch(data));
  }
  return { state, pending, onSubmit };
}

/** "Answers": length, default jurisdiction and citation style, saved together with Save. */
function AnswersSection({ preferences }: { preferences: AnswerPreferences }) {
  const [length, setLength] = useState<AnswerLength>(preferences.answerLength);
  const [style, setStyle] = useState<CitationStyle>(preferences.citationStyle);
  const [saved, setSaved] = useState(false);
  const [jurisdiction, setJurisdiction] = useState(preferences.defaultJurisdiction ?? "");
  /** The field's error: the client's length check, or the action's; cleared when the person edits the field. */
  const [clientError, setClientError] = useState<string | null>(null);
  const [fieldEdited, setFieldEdited] = useState(false);
  const save = useGuardedForm(savePreferencesAction, PREFERENCES_FAILED_COPY, () => {
    setSaved(true);
    // Show the value as stored: the server trims it.
    setJurisdiction((v) => v.trim());
  });
  const id = useId();
  const serverFieldError = save.state?.field === "defaultJurisdiction" && !fieldEdited ? save.state.error : undefined;
  const fieldError = clientError ?? serverFieldError;
  const otherError = save.state && !save.state.field ? save.state.error : undefined;
  const changed = () => setSaved(false);
  const count = jurisdiction.length >= JURISDICTION_COUNT_FROM ? jurisdictionCount(jurisdiction.length) : null;

  return (
    <Section title={ANSWERS_HEADING} description={ANSWERS_DESCRIPTION}>
      <form
        onSubmit={(e) => {
          setSaved(false);
          if (jurisdiction.trim().length > JURISDICTION_MAX) {
            // Never cut a paste: say so with the server's own copy.
            e.preventDefault();
            setClientError(JURISDICTION_TOO_LONG);
            return;
          }
          setClientError(null);
          setFieldEdited(false);
          save.onSubmit(e);
        }}
        className="flex flex-col gap-6"
      >
        <input type="hidden" name="answerLength" value={length} />
        <input type="hidden" name="citationStyle" value={style} />
        <RadioOptions
          legend={ANSWER_LENGTH_LABEL}
          showLegend
          options={LENGTHS}
          value={length}
          onChange={(v) => {
            setLength(v);
            changed();
          }}
        />
        <div className="flex flex-col gap-2">
          <label htmlFor={`${id}-jurisdiction`} className={LABEL}>
            {DEFAULT_JURISDICTION_LABEL}
          </label>
          <Input
            id={`${id}-jurisdiction`}
            name="defaultJurisdiction"
            autoComplete="off"
            value={jurisdiction}
            onChange={(e) => {
              setJurisdiction(e.target.value);
              setClientError(null);
              setFieldEdited(true);
              changed();
            }}
            invalid={Boolean(fieldError)}
            aria-describedby={cn(`${id}-hint`, count && `${id}-count`, fieldError && `${id}-jurisdiction-error`)}
          />
          <p id={`${id}-hint`} className="text-caption text-muted-foreground">
            {DEFAULT_JURISDICTION_HINT}
          </p>
          {count ? (
            <p id={`${id}-count`} className="text-caption text-muted-foreground">
              {count}
            </p>
          ) : null}
          {fieldError ? <FieldError id={`${id}-jurisdiction-error`}>{fieldError}</FieldError> : null}
        </div>
        <RadioOptions
          legend={CITATION_STYLE_LABEL}
          showLegend
          options={STYLES}
          value={style}
          onChange={(v) => {
            setStyle(v);
            changed();
          }}
        />
        <div className="flex flex-col items-start gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" size="lg" className="px-4 text-small" disabled={save.pending}>
              {SAVE_COPY}
            </Button>
            {/* Polite and always present, so a save is announced when it fills. */}
            <p role="status" className="text-small text-muted-foreground">
              {saved && !save.pending ? PREFERENCES_SAVED_COPY : ""}
            </p>
          </div>
          {otherError ? <FieldError id={`${id}-error`}>{otherError}</FieldError> : null}
        </div>
      </form>
    </Section>
  );
}

/** One remembered item: its text, where it applies, and Delete. */
function MemoryRow({ item, onDeleted }: { item: RememberedItem; onDeleted: (id: string) => void }) {
  const remove = useGuardedForm(deleteMemoryAction, MEMORY_FAILED_COPY, () => onDeleted(item.id));
  const id = useId();
  return (
    <li className="flex flex-col gap-2 border-b border-border py-3 first:pt-0 last:border-b-0 last:pb-0">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <span id={`${id}-text`} className="text-body break-words">
            {item.text}
          </span>
          <span className="text-caption text-muted-foreground">{item.scope}</span>
        </div>
        <form onSubmit={remove.onSubmit} className="shrink-0 sm:-mr-2">
          <input type="hidden" name="memoryId" value={item.id} />
          <Button
            type="submit"
            variant="ghost"
            size="sm"
            data-memory-delete={item.id}
            disabled={remove.pending}
            aria-describedby={`${id}-text`}
          >
            {DELETE_MEMORY_COPY}
          </Button>
        </form>
      </div>
      {remove.state?.error ? <FieldError id={`${id}-error`}>{remove.state.error}</FieldError> : null}
    </li>
  );
}

/** "Remembered": what `/remember` saved, newest first, each with Delete. */
function RememberedSection({ memories }: { memories: readonly RememberedItem[] }) {
  // Hidden at once on success; the page's next render (the action revalidates /settings) drops them too.
  const [gone, setGone] = useState<ReadonlySet<string>>(() => new Set());
  const [announcement, setAnnouncement] = useState("");
  const rows = memories.filter((m) => !gone.has(m.id));
  const list = useRef<HTMLDivElement>(null);
  // After a delete: focus the next row's Delete, else the one before, else the empty line.
  const focusAfter = useRef<{ next: string | null } | null>(null);

  function deleted(id: string) {
    const at = rows.findIndex((m) => m.id === id);
    focusAfter.current = { next: (rows[at + 1] ?? rows[at - 1])?.id ?? null };
    setGone((prev) => new Set(prev).add(id));
    setAnnouncement(MEMORY_DELETED_COPY);
  }

  useEffect(() => {
    const pending = focusAfter.current;
    if (!pending) return;
    focusAfter.current = null;
    const root = list.current;
    const next = pending.next === null ? null : root?.querySelector<HTMLElement>(`[data-memory-delete="${CSS.escape(pending.next)}"]`);
    (next ?? root?.querySelector<HTMLElement>("[data-memory-empty]"))?.focus();
  }, [gone]);

  return (
    <Section title={REMEMBERED_HEADING} description={REMEMBERED_DESCRIPTION}>
      <div ref={list}>
        {rows.length === 0 ? (
          <p data-memory-empty="" tabIndex={-1} className="text-body">
            {REMEMBERED_EMPTY_COPY}
          </p>
        ) : (
          <ul className="flex flex-col">
            {rows.map((m) => (
              <MemoryRow key={m.id} item={m} onDeleted={deleted} />
            ))}
          </ul>
        )}
      </div>
      <p role="status" className="sr-only">
        {announcement}
      </p>
    </Section>
  );
}

/**
 * Settings' account sections (C6), below this browser's Theme and Mode: "Answers" saves with its own Save
 * (the page's one primary button); "Remembered" deletes an item at once.
 */
export function AnswerSettings({ preferences, memories }: { preferences: AnswerPreferences; memories: readonly RememberedItem[] }) {
  return (
    <>
      <AnswersSection preferences={preferences} />
      <RememberedSection memories={memories} />
    </>
  );
}

/** The same two sections for a visitor: the app's sign-in prompt, in place. */
export function AnswerSettingsSignIn() {
  return (
    <div className="flex flex-col items-start gap-4">
      <p className="text-body">{signInToUse(`${ANSWERS_HEADING} and ${REMEMBERED_HEADING}`)}</p>
      <SignInActions />
    </div>
  );
}
