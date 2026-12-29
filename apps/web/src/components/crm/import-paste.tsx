"use client";

import { importFields, type CustomProperty, type FilledValue, type ImportFile, type PastedField, type PasteDraft } from "@spector/core";
import { useId, useState } from "react";
import { Button, Checkbox } from "../ui";
import { counted, IMPORT_NOUN } from "./import-parts";
import { PasteBox, pastedName, pastedText } from "./paste-fill";

/*
 * Import from something pasted (M1, Slice 6, Smart fill): a signature, a letterhead or a list of contacts, instead of a
 * file. Everyone in it is listed with the words each detail is from, and nobody is ticked until a person ticks them.
 * Those ticked go on as a file's rows would, to the same Review.
 */

type Read = Extract<PasteDraft, { status: "read" }>;
export interface PastedFile {
  file: ImportFile;
  mapping: Record<string, string | null>;
}

const valuesOf = (f: PastedField): FilledValue[] => [f, ...(f.others ?? [])];

/** Those ticked, as a file's columns and rows: one column for each property any of them has. */
export function pastedFile(object: "client" | "person", defs: readonly CustomProperty[], records: readonly (readonly { field: PastedField; pick: number }[])[]): PastedFile {
  const used = new Set(records.flatMap((r) => r.map((v) => v.field.property)));
  const fields = importFields(object, defs).filter((f) => used.has(f.key));
  const headers: string[] = [];
  for (const f of fields) {
    // Two of the firm's own properties can have one name.
    let header = f.label;
    for (let n = 2; headers.includes(header); n++) header = `${f.label} (${n})`;
    headers.push(header);
  }
  return {
    file: {
      headers,
      // A file's first row is its header, so its first record is row 2.
      rows: records.map((r, i) => ({ n: i + 2, cells: fields.map((f) => r.flatMap(({ field, pick }) => (field.property === f.key ? [pastedText({ type: field.type === "choice" ? "choice" : "text", options: field.options }, valuesOf(field)[pick]!.value)] : []))[0] ?? "") })),
    },
    mapping: Object.fromEntries(headers.map((h, i) => [h, fields[i]!.key])),
  };
}

export function ImportPaste({ object, defs, busy, onReady, onCancel }: { object: "client" | "person"; defs: readonly CustomProperty[]; busy: boolean; onReady: (pasted: PastedFile) => void; onCancel: () => void }) {
  const noun = IMPORT_NOUN[object];
  const [draft, setDraft] = useState<Read | null>(null);
  const [ticked, setTicked] = useState<ReadonlySet<number>>(new Set());
  /** Which value of a field that has several, by "record:property". */
  const [picks, setPicks] = useState<Record<string, number>>({});
  const id = useId();

  if (!draft)
    return (
      <PasteBox
        object={object}
        verb="Read it"
        hint={`An email signature, a letter or a list. You choose which ${noun[1]} to import from it.`}
        onRead={(read) => {
          setDraft(read);
          setTicked(new Set());
          setPicks({});
        }}
        onCancel={onCancel}
      />
    );

  const { records, more } = draft;
  const tick = (i: number, on: boolean) => setTicked((was) => new Set(on ? [...was, i] : [...was].filter((n) => n !== i)));
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <h3 id={id} role="status" className="min-w-0 flex-1 text-sm text-ink-2">
          Spector found {counted(records.length, noun)} in what you pasted. Look at each, and tick the ones to import.
        </h3>
        {records.length > 1 ? (
          <Button size="sm" variant="ghost" onClick={() => setTicked(new Set(ticked.size === records.length ? [] : records.map((_, i) => i)))}>
            {ticked.size === records.length ? "Untick all" : "Tick all"}
          </Button>
        ) : null}
      </div>
      <ul className="flex flex-col divide-y divide-line rounded-md border border-line">
        {records.map((record, i) => {
          const name = pastedName(record);
          return (
            <li key={i} data-pasted={i} className="flex items-start gap-3 px-3 py-3">
              <Checkbox id={`${id}-${i}`} checked={ticked.has(i)} onCheckedChange={(v) => tick(i, v === true)} className="mt-0.5" />
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <label htmlFor={`${id}-${i}`} className="text-sm font-medium break-words text-ink">
                  {name}
                </label>
                <dl className="grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[7rem_minmax(0,1fr)]">
                  {record.map((f) => {
                    const at = picks[`${i}:${f.property}`] ?? 0;
                    const values = valuesOf(f);
                    return (
                      <div key={f.property} className="contents">
                        <dt className="text-muted">{f.label}</dt>
                        <dd className="min-w-0 break-words text-ink">
                          {pastedText(f, values[at]!.value)}
                          {/* Said only when it isn't the value itself, copied. */}
                          {values[at]!.words.trim() === pastedText(f, values[at]!.value) ? null : <span className="block text-xs text-muted">“{values[at]!.words}”</span>}
                          {values.map((v, n) =>
                            n === at ? null : (
                              <span key={n} className="flex flex-wrap items-baseline gap-x-2 text-xs text-muted">
                                <span>
                                  Or <span className="text-ink-2">{pastedText(f, v.value)}</span>
                                </span>
                                <Button variant="link" size="sm" className="h-auto min-h-6 p-0 text-xs" aria-label={`Use this: ${pastedText(f, v.value)}, for ${name}'s ${f.label}`} onClick={() => setPicks((all) => ({ ...all, [`${i}:${f.property}`]: n }))}>
                                  Use this
                                </Button>
                              </span>
                            ),
                          )}
                        </dd>
                      </div>
                    );
                  })}
                </dl>
              </div>
            </li>
          );
        })}
      </ul>
      {more ? <p className="text-sm text-muted">That&apos;s as many as Spector reads at once. Import these, then paste the rest.</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button
          variant="primary"
          disabled={!ticked.size}
          loading={busy}
          onClick={() => onReady(pastedFile(object, defs, records.flatMap((r, i) => (ticked.has(i) ? [r.map((field) => ({ field, pick: picks[`${i}:${field.property}`] ?? 0 }))] : []))))}
        >
          {ticked.size ? `Review ${counted(ticked.size, noun)}` : "Review"}
        </Button>
        <Button variant="ghost" onClick={() => setDraft(null)} disabled={busy}>
          Paste something else
        </Button>
      </div>
    </section>
  );
}
