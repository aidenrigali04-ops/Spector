"use client";

import { PASTE_TEXT_MAX, sameValue, type FilledValue, type PastedField, type PasteDraft, type PropertyValue } from "@spector/core";
import { Check, Sparkles, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { useAsking } from "../ai/asking";
import { SpectorMark } from "../brand/logos";
import { Button, Field, IconButton, Radios, Textarea } from "../ui";
import { amountText, dateOnly } from "./record-words";

/*
 * Smart fill (M1, Slice 6): an email signature, a letterhead or an engagement letter, pasted into Create client or Create
 * person, fills the form in. Each value it fills shows the words it's from, and stays marked until someone presses Looks
 * right, chooses another, or types over it. What a person typed is never replaced: theirs stays, and what was pasted is
 * offered under it. A form sent with values nobody has looked at stops once and names them.
 */

type Read = Extract<PasteDraft, { status: "read" }>;

const valuesOf = (f: PastedField): FilledValue[] => [f, ...(f.others ?? [])];
const list = (words: string[]) => new Intl.ListFormat("en-US").format(words);

/** A value as a person reads it. */
export function pastedText({ type, options }: Pick<PastedField, "type" | "options">, value: PropertyValue): string {
  if (type === "number" || type === "money") return amountText(type === "money", value);
  if (type === "date") return dateOnly(String(value));
  return options?.find((o) => o.value === value)?.label ?? String(value);
}

/** Who a record is: "Northlake Cold Storage, Inc.", "Ines Calloway", or their email when that's all there is. */
export function pastedName(record: readonly PastedField[]): string {
  const of = (property: string) => record.find((f) => f.property === property)?.value;
  return String(of("name") ?? ([of("first_name"), of("last_name")].filter(Boolean).join(" ") || (of("email") ?? of("phone") ?? record[0]!.value)));
}

const SAYS: Record<Exclude<PasteDraft["status"], "read">, string> = {
  empty: "There's nothing pasted yet.",
  none: "Spector found nobody to add in this.",
  refused: "Spector couldn't read this.",
};

/* ───────────────────────────── the box to paste in ───────────────────────────── */

/** Where something is pasted and read. Leaving it stops the reading, and nothing pasted is kept. */
export function PasteBox({
  object,
  clientId = null,
  hint,
  verb,
  onRead,
  onCancel,
}: {
  object: "client" | "person";
  clientId?: string | null;
  hint: string;
  /** What its button says: "Fill in". */
  verb: string;
  onRead: (draft: Read) => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState("");
  const { asked, now, send, stop, dismiss } = useAsking<object, { draft: PasteDraft }>(`paste:${object}:${clientId ?? ""}`, (got) => (typeof got.status === "string" ? { draft: got as unknown as PasteDraft } : null));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => dismiss, []);
  const reply = asked?.reply;
  const asking = reply?.status === "asking";
  const tooLong = text.length > PASTE_TEXT_MAX;
  const said = reply?.status === "read" && reply.draft.status !== "read" ? SAYS[reply.draft.status] : reply?.status === "failed" ? reply.message : reply?.status === "stopped" ? "Stopped." : asking ? "Reading what you pasted…" : null;

  const read = async () => {
    if (asking || tooLong || !text.trim()) return;
    await send({}, "/api/crm/paste", { object, clientId, text });
    const answer = now()?.reply;
    if (answer?.status === "read" && answer.draft.status === "read") onRead(answer.draft);
  };

  return (
    <div className="flex flex-col gap-2.5 rounded-md border border-line-strong bg-paper p-3 shadow-button">
      <Field label={object === "client" ? "Paste a signature, a letterhead or an engagement letter" : "Paste an email signature or a letter"} hint={hint} error={tooLong ? `That's too long to read at once. Paste the part that says who it's from, up to ${PASTE_TEXT_MAX.toLocaleString("en-US")} characters.` : undefined}>
        {(ids) => (
          <Textarea
            id={ids.id}
            aria-describedby={ids.describedBy}
            invalid={ids.invalid}
            rows={6}
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              // The form's own shortcut, for the box that's open.
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                void read();
              }
            }}
            className="max-h-72 bg-paper"
          />
        )}
      </Field>
      <p role="status" className="text-xs text-ink-2 empty:hidden">
        {said}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" loading={asking} disabled={!text.trim() || tooLong} onClick={() => void read()}>
          <Sparkles aria-hidden className="size-3.5" />
          {verb}
        </Button>
        {asking ? (
          <Button size="sm" variant="ghost" onClick={stop}>
            Stop
          </Button>
        ) : (
          <Button size="sm" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </div>
  );
}

/* ───────────────────────────── the form it fills in ───────────────────────────── */

interface Mark {
  field: PastedField;
  /** Which of the values the text gives: 0 is the first. */
  pick: number;
  /** `check`: filled in, and nobody has looked. `offer`: the form has another, which stays unless this is chosen. */
  state: "check" | "looked" | "offer";
  /** The form has a box for it; the rest are listed under the form. */
  box: boolean;
}

export interface PasteForm {
  /** What each box of the form holds, by property. One that nobody has touched holds "", whatever it shows. */
  values: Record<string, string>;
  fill: (values: Record<string, string>) => void;
  /** What a box shows that nobody has touched. */
  shown?: Record<string, string>;
}

/** Fills a form in from something pasted, and keeps what has been looked at. */
export function usePasteFill({ on, object, clientId, noun, form }: { on: boolean; object: "client" | "person"; clientId?: string; /** The button that saves it. */ noun: string; form: PasteForm }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Read | null>(null);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [stopped, setStopped] = useState(false);
  // What's in the form when an answer comes, which may not be what was when it was asked.
  const latest = useRef(form);
  useEffect(() => {
    latest.current = form;
  });
  const opener = useRef<HTMLButtonElement>(null);

  const cleared = (was: readonly Mark[], values: Record<string, string>) =>
    Object.fromEntries(was.flatMap((m) => (m.box && m.state !== "offer" && values[m.field.property] === String(valuesOf(m.field)[m.pick]!.value) ? [[m.field.property, ""]] : [])));

  const take = (record: readonly PastedField[]) => {
    const { values: now, shown = {}, fill } = latest.current;
    // What was filled in before, and left as it was, gives way.
    const values = { ...now, ...cleared(marks, now) };
    const next: Record<string, string> = { ...cleared(marks, now) };
    setMarks(
      record.flatMap((field): Mark[] => {
        const held = values[field.property];
        if (held === undefined) return [{ field, pick: 0, state: "check", box: false }];
        const same = (v: PropertyValue) => sameValue(field.type, v, held || shown[field.property] || null);
        if (held.trim()) return same(field.value) && !field.others?.length ? [] : [{ field, pick: valuesOf(field).findIndex((v) => same(v.value)), state: "offer", box: true }];
        if (same(field.value) && !field.others?.length) return [];
        next[field.property] = String(field.value);
        return [{ field, pick: 0, state: "check", box: true }];
      }),
    );
    fill(next);
    setStopped(false);
    setDraft(null);
    setOpen(false);
  };
  const set = (property: string, to: Partial<Mark>) => setMarks((all) => all.map((m) => (m.field.property === property ? { ...m, ...to } : m)));
  const choose = (mark: Mark, pick: number) => {
    set(mark.field.property, { pick, state: "looked" });
    if (mark.box) form.fill({ [mark.field.property]: String(valuesOf(mark.field)[pick]!.value) });
  };
  const undo = () => {
    form.fill(cleared(marks, form.values));
    setMarks([]);
    setStopped(false);
    requestAnimationFrame(() => opener.current?.focus());
  };

  const left = marks.filter((m) => m.state === "check");
  const filled = marks.filter((m) => m.state !== "offer");
  const names = list(left.map((m) => m.field.label));

  const panel = !on ? null : draft ? (
    <Who records={draft.records} onChoose={take} onCancel={() => setDraft(null)} />
  ) : open ? (
    <PasteBox
      object={object}
      clientId={clientId}
      verb="Fill in"
      hint={`Spector fills in the form from it. Nothing is saved until you press ${noun}.`}
      onRead={(read) => (read.records.length === 1 ? take(read.records[0]!) : (setDraft(read), setOpen(false)))}
      onCancel={() => {
        setOpen(false);
        requestAnimationFrame(() => opener.current?.focus());
      }}
    />
  ) : (
    <div className="flex flex-col gap-1.5">
      {marks.length ? (
        <p role="status" className="flex items-start gap-1.5 text-sm text-ink-2">
          <SpectorMark size={16} className="mt-0.5 shrink-0" />
          <span className="min-w-0 break-words">
            {left.length ? `Filled in from what you pasted. Still to look at: ${names}.` : filled.length ? "You've looked at everything Spector filled in." : "What you pasted gives other details than the form has. They're under each one."}
          </span>
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        {left.length > 1 ? (
          <Button size="sm" onClick={() => setMarks((all) => all.map((m) => (m.state === "check" ? { ...m, state: "looked" } : m)))}>
            <Check aria-hidden className="size-3.5" />
            They all look right
          </Button>
        ) : null}
        <Button ref={opener} size="sm" variant={marks.length ? "ghost" : "secondary"} onClick={() => setOpen(true)}>
          <Sparkles aria-hidden className="size-3.5" />
          {marks.length ? "Paste something else" : "Fill from pasted text"}
        </Button>
        {filled.length ? (
          <Button size="sm" variant="ghost" onClick={undo}>
            Undo
          </Button>
        ) : null}
      </div>
    </div>
  );

  const extras = marks.filter((m) => !m.box);
  return {
    panel,
    /** What goes under a box: where its value is from, or what was pasted beside what someone typed. */
    under: (property: string) => {
      const mark = marks.find((m) => m.box && m.field.property === property);
      return mark ? <From mark={mark} onLooked={() => set(property, { state: "looked" })} onChoose={(pick) => choose(mark, pick)} /> : undefined;
    },
    /** A box nobody has looked at since it was filled in. */
    marked: (property: string) => (marks.some((m) => m.box && m.field.property === property && m.state === "check") ? "border-cta/60 bg-cta-soft/50" : undefined),
    /** Someone typed in it: it's theirs now. */
    edited: (property: string) => setMarks((all) => (all.some((m) => m.field.property === property) ? all.filter((m) => m.field.property !== property) : all)),
    /** What the form has no box for, saved with it. */
    extras: extras.length ? (
      <fieldset className="min-w-0 rounded-md border border-line px-3 pt-1 pb-3">
        <legend className="px-1 text-sm font-medium text-ink">Also from what you pasted</legend>
        <ul className="flex flex-col gap-3">
          {extras.map((mark) => (
            <li key={mark.field.property} data-filled={mark.field.property} className="flex items-start gap-2">
              <div className="flex min-w-0 flex-1 flex-col gap-0.5 text-sm">
                <span className="font-medium text-ink">{mark.field.label}</span>
                <span className="break-words text-ink">{pastedText(mark.field, valuesOf(mark.field)[mark.pick]!.value)}</span>
                <From mark={mark} onLooked={() => set(mark.field.property, { state: "looked" })} onChoose={(pick) => choose(mark, pick)} />
              </div>
              <IconButton label={`Leave out ${mark.field.label}`} size="sm" onClick={() => setMarks((all) => all.filter((m) => m !== mark))}>
                <X />
              </IconButton>
            </li>
          ))}
        </ul>
      </fieldset>
    ) : null,
    values: extras.map((m) => ({ property: m.field.property, value: valuesOf(m.field)[m.pick]!.value as string | number })),
    /** Whether a save waits, once, for what nobody has looked at. */
    stops: (): boolean => {
      if (!left.length || stopped) return false;
      setStopped(true);
      return true;
    },
    notice:
      stopped && left.length ? (
        <p ref={intoView} role="alert" className="text-sm font-medium text-ink">
          Not saved yet. Look at what Spector filled in: {names}. Then press {noun} again.
        </p>
      ) : null,
  };
}

/** It comes at the end of a form that can be longer than its sheet, and the button that was pressed is outside it. */
const intoView = (el: HTMLElement | null) => el?.scrollIntoView?.({ block: "nearest" });

/** Where a value is from, and the others there are to choose from. */
function From({ mark: { field, pick, state }, onLooked, onChoose }: { mark: Mark; onLooked: () => void; onChoose: (pick: number) => void }) {
  const values = valuesOf(field);
  const at = values[pick];
  const others = values.flatMap((v, i) => (i === pick ? [] : [{ ...v, i }]));
  return (
    <span data-from={field.property} className="flex min-w-0 flex-1 flex-col gap-1 text-xs text-muted">
      {state === "offer" ? null : (
        <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <span className="min-w-0 break-words">“{at!.words}”</span>
          {state === "check" ? (
            <Button variant="link" size="sm" className="h-auto min-h-6 shrink-0 p-0 text-xs" data-look aria-label={`Looks right: ${field.label}`} onClick={(e) => (nextLook(e.currentTarget), onLooked())}>
              Looks right
            </Button>
          ) : (
            <span className="inline-flex shrink-0 items-center gap-1 text-ok">
              <Check aria-hidden className="size-3" />
              Looked at
            </span>
          )}
        </span>
      )}
      {others.map((v) => (
        <span key={v.i} className="flex flex-wrap items-baseline gap-x-2">
          <span className="min-w-0 break-words">
            {state === "offer" ? "What you pasted says " : "Or "}
            <span className="text-ink-2">{pastedText(field, v.value)}</span>
          </span>
          <Button variant="link" size="sm" className="h-auto min-h-6 shrink-0 p-0 text-xs" aria-label={`Use this: ${pastedText(field, v.value)}, for ${field.label}`} onClick={() => onChoose(v.i)}>
            Use this
          </Button>
        </span>
      ))}
    </span>
  );
}

/** The button goes as it's pressed: the keyboard goes on to the next one, or to the box this was about. */
function nextLook(button: HTMLElement) {
  const all = [...(button.closest("form") ?? document).querySelectorAll<HTMLElement>("[data-look]")];
  const at = all.indexOf(button);
  const next = all[at + 1] ?? all[at - 1] ?? button.closest("[data-filled]")?.querySelector<HTMLElement>("input, button:not([data-look])");
  next?.focus();
}

/** The text gives several people: which one is this? */
function Who({ records, onChoose, onCancel }: { records: PastedField[][]; onChoose: (record: PastedField[]) => void; onCancel: () => void }) {
  const [picked, setPicked] = useState("0");
  const heading = useId();
  return (
    <section aria-labelledby={heading} className="flex flex-col gap-3 rounded-md border border-line-strong bg-paper p-3 shadow-button">
      <h3 id={heading} className="text-sm font-semibold text-ink">
        What you pasted gives {records.length}. Which one is this?
      </h3>
      <Radios
        aria-label="Who to fill in"
        className="max-h-60 overflow-y-auto"
        value={picked}
        onValueChange={setPicked}
        options={records.map((r, i) => ({ value: String(i), label: pastedName(r), hint: r.filter((f) => ["title", "email", "phone"].includes(f.property)).map((f) => String(f.value)).join(", ") || undefined }))}
      />
      <div className="flex gap-2">
        <Button size="sm" onClick={() => onChoose(records[Number(picked)]!)}>
          Fill in
        </Button>
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </section>
  );
}
