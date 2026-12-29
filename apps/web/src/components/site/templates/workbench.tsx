"use client";

import { clsx } from "clsx";
import { Copy, Download, PenLine, Printer } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState, type MouseEvent } from "react";
import { siteButton } from "../buttons";
import { FIRST_TEMPLATE_KEY, SITE_LINKS } from "../links";
import { captionFacts } from "./caption";
import { idle, inSentence, resolve, sheet, wholeText, type DocumentKind, type Field, type Values } from "./format";
import { Paper } from "./paper";

/*
 * Filling a template in: the questions on the left, the document on the right, changing as they're answered. Pressing a
 * blank in the document goes to its question; answering one brings its place in the document into view. Everything
 * happens in the visitor's browser: what they type stays in this tab, and the file is made here.
 */

const keep = (slug: string) => `spector:template:${slug}`;

function QuestionField({ field, value, onChange, onFocus }: { field: Field; value: string; onChange: (v: string) => void; onFocus: () => void }) {
  const id = `f-${field.id}`;
  const tips = field.kind === "blank" ? [field.type === "lines" ? "One on each line" : "", (field.hint ?? "").replace(/\.$/, "")].filter(Boolean) : [];
  const says = tips.length > 1 || /[.?] /.test(tips[0] ?? "") ? `${tips.join(". ")}.` : (tips[0] ?? "");
  const hint = says ? `${id}-hint` : undefined;
  if (field.kind === "choice")
    return (
      <fieldset className="tpl-choice" onFocus={onFocus}>
        <legend>{field.label}</legend>
        {field.options.map((o) => (
          <label key={o.value}>
            <input type="radio" name={id} id={o.value === value ? id : undefined} value={o.value} checked={o.value === value} onChange={() => onChange(o.value)} />
            <span aria-hidden="true" />
            {o.label}
          </label>
        ))}
      </fieldset>
    );
  const shared = { id, name: id, value, "aria-describedby": hint, onFocus, autoComplete: "off" };
  return (
    <div className="tpl-field">
      <label htmlFor={id}>{field.label}</label>
      {field.type === "long" || field.type === "lines" ? (
        <textarea {...shared} rows={field.type === "lines" ? 3 : 2} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input
          {...shared}
          type={field.type === "date" ? "date" : "text"}
          inputMode={field.type === "money" ? "decimal" : field.type === "number" ? "numeric" : undefined}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
      {says ? <p id={hint}>{says}</p> : null}
    </div>
  );
}

export function Workbench({
  slug,
  title,
  name,
  kind,
  fields,
  words,
  signable,
}: {
  slug: string;
  title: string;
  name: string;
  kind: DocumentKind;
  fields: string;
  words: string;
  /** Two or more people sign it, so Spector can send it to them. */
  signable: boolean;
}) {
  const doc = useMemo(() => sheet(title, kind, fields, words), [title, kind, fields, words]);
  const [values, setValues] = useState<Values>({});
  /** The answers as last set, drawn or not: what was typed early is put back in the same moment as what was kept. */
  const latest = useRef(values);
  const [active, setActive] = useState<string | null>(null);
  const [said, say] = useState("");
  const paper = useRef<HTMLDivElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const tab = useId();
  const router = useRouter();

  const pieces = useMemo(() => resolve(doc, values), [doc, values]);
  const facts = useMemo(() => captionFacts(doc.fields, values), [doc, values]);
  // Only what these choices call for: a car's number isn't asked about when it's a house.
  const picked = doc.fields.map((f) => (f.kind === "choice" ? values[f.id] || f.standard : "")).join("|");
  const asked = useMemo(() => {
    const out = idle(doc, Object.fromEntries(picked.split("|").map((v, i) => [doc.fields[i]!.id, v])));
    return doc.fields.filter((f) => !out.has(f.id));
  }, [doc, picked]);
  const blanks = asked.filter((f) => f.kind === "blank");
  const filled = blanks.filter((f) => values[f.id]?.trim()).length;
  const groups = useMemo(() => {
    const out = new Map<string, Field[]>();
    for (const f of asked) out.set(f.group, [...(out.get(f.group) ?? []), f]);
    return [...out];
  }, [asked]);

  // What was typed before this page came alive, and what this tab kept from before a reload.
  useEffect(() => {
    const typed: Values = {};
    for (const el of form.current?.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input:not([type=radio]), textarea") ?? []) if (el.value) typed[el.name.slice(2)] = el.value;
    let kept: Values = {};
    try {
      const read: unknown = JSON.parse(sessionStorage.getItem(keep(slug)) ?? "{}");
      if (read && typeof read === "object") kept = Object.fromEntries(Object.entries(read).filter(([, v]) => typeof v === "string"));
    } catch {
      // Nothing kept, or storage refused: the page starts blank.
    }
    const found = { ...kept, ...typed };
    if (Object.keys(found).length)
      queueMicrotask(() => {
        latest.current = { ...found, ...latest.current };
        setValues(latest.current);
      });
  }, [slug]);

  const change = (edit: (v: Values) => Values) => {
    const next = edit(latest.current);
    latest.current = next;
    setValues(next);
    say("");
    try {
      sessionStorage.setItem(keep(slug), JSON.stringify(next));
    } catch {
      // Storage refused: it's still on the page.
    }
  };

  // The place in the document a question is about: marked, and in view beside it.
  useEffect(() => {
    const marks = paper.current?.querySelectorAll<HTMLElement>("[data-b], [data-by]") ?? [];
    let first: HTMLElement | null = null;
    for (const el of marks) {
      const on = active !== null && (el.dataset.b === active || Boolean(el.dataset.by?.split(" ").includes(active)));
      el.toggleAttribute("data-on", on);
      if (on) first ??= el;
    }
    if (!first || !window.matchMedia("(min-width: 1024px)").matches) return;
    const { top, bottom } = first.getBoundingClientRect();
    if (top < 120 || bottom > window.innerHeight - 80)
      window.scrollBy({ top: top - window.innerHeight * 0.38, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    // Only when another question is picked, or its answer moves things: not on every scroll.
  }, [active, pieces]);

  const toQuestion = (e: MouseEvent) => {
    const id = (e.target as HTMLElement).closest<HTMLElement>("[data-b]")?.dataset.b;
    if (!id) return;
    const fill = document.getElementById(`${tab}-fill`) as HTMLInputElement | null;
    if (fill) fill.checked = true;
    const field = document.getElementById(`f-${id}`);
    field?.focus({ preventScroll: window.matchMedia("(min-width: 1024px)").matches });
    field?.scrollIntoView({ block: "nearest" });
  };

  const word = async () => {
    const { fileName, wordFile } = await import("./word");
    const url = URL.createObjectURL(wordFile({ name, kind, pieces, facts }));
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName(name);
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    say(`Saved to your downloads as ${fileName(name)}`);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(wholeText(pieces));
      say("Copied. Paste it anywhere.");
    } catch {
      say("Your browser wouldn’t copy it. Download the Word file instead.");
    }
  };
  const send = () => {
    try {
      sessionStorage.setItem(FIRST_TEMPLATE_KEY, JSON.stringify({ slug, values }));
    } catch {
      // Storage refused: sign-up still works, and the template can be added again from here.
    }
    router.push(SITE_LINKS.startFree);
  };

  return (
    <div className="tpl-desk">
      <div className="tpl-tabs" role="radiogroup" aria-label="Show">
        <input type="radio" name={tab} id={`${tab}-read`} defaultChecked className="tpl-show-read" />
        <label htmlFor={`${tab}-read`}>The document</label>
        <input type="radio" name={tab} id={`${tab}-fill`} className="tpl-show-fill" />
        <label htmlFor={`${tab}-fill`}>Fill it in</label>
      </div>
      <div className="tpl-side">
        <form ref={form} className="tpl-form" aria-label={`Fill in the ${inSentence(name)}`} onSubmit={(e) => e.preventDefault()}>
          <div className="tpl-form-top">
            <h2>Fill it in</h2>
            <p>
              {filled} of {blanks.length} blanks
            </p>
            <span aria-hidden="true">
              <i style={{ transform: `scaleX(${blanks.length ? filled / blanks.length : 0})` }} />
            </span>
          </div>
          <div className="tpl-questions">
            {groups.map(([group, list]) => (
              <section key={group} aria-label={group}>
                <h3>{group}</h3>
                {list.map((f) => (
                  <QuestionField
                    key={f.id}
                    field={f}
                    value={f.kind === "choice" ? values[f.id] || f.standard : (values[f.id] ?? "")}
                    onChange={(v) => change((all) => ({ ...all, [f.id]: v }))}
                    onFocus={() => setActive(f.id)}
                  />
                ))}
              </section>
            ))}
            <p className="tpl-example">
              {filled ? (
                <button type="button" onClick={() => change((all) => Object.fromEntries(Object.entries(all).filter(([id]) => doc.fields.some((f) => f.id === id && f.kind === "choice"))))}>
                  Clear the blanks
                </button>
              ) : (
                <button type="button" onClick={() => change((all) => ({ ...all, ...Object.fromEntries(blanks.map((f) => [f.id, f.example])) }))}>
                  Fill it with an example
                </button>
              )}
            </p>
          </div>
        </form>
        <div className="tpl-actions">
          <button type="button" onClick={word} className={siteButton("primary", "w-full")}>
            <Download aria-hidden="true" className="size-[18px]" />
            Download in Word
          </button>
          <div>
            <button type="button" onClick={() => window.print()} className={siteButton("secondary", "px-3!")}>
              <Printer aria-hidden="true" className="size-4" />
              Print or PDF
            </button>
            <button type="button" onClick={copy} className={siteButton("secondary", "px-3!")}>
              <Copy aria-hidden="true" className="size-4" />
              Copy
            </button>
          </div>
          {signable ? (
            <button type="button" onClick={send} className="tpl-send">
              <PenLine aria-hidden="true" />
              <span>
                <b>Send it for signature</b> with a free trial of Spector
              </span>
            </button>
          ) : null}
          <p role="status" className={clsx("tpl-said", !said && "sr-only")}>
            {said}
          </p>
          <p className="tpl-private">What you type stays in this tab.</p>
        </div>
      </div>
      {/* A shortcut for the mouse: every blank has its own labelled question in the form. */}
      <div ref={paper} className="tpl-sheet" onClick={toQuestion}>
        <Paper pieces={pieces} kind={kind} facts={facts} label={name} />
      </div>
    </div>
  );
}
