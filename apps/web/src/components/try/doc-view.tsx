import type { DocJSON } from "@spector/core/docs";
import { clsx } from "clsx";
import { Fragment, type ReactNode } from "react";
import { CASE_FILE } from "./data/case-file";
import { docText } from "./markup";

/** A document's text on the page, for reading. `mark` is a passage to highlight; its first piece has [data-passage]. */
export function DocView({ body, mark, className }: { body: DocJSON; mark?: string | null; className?: string }) {
  return <div className={clsx("prose-legal flex flex-col gap-3", className)}>{(body.content ?? []).map((b, i) => <Fragment key={i}>{block(b, mark ?? null)}</Fragment>)}</div>;
}

/** A filing as it arrived: its pages, the caption on the first, numbered at the foot. */
export function PdfPages({ pages, mark, wide = false }: { pages: DocJSON[]; mark?: string | null; wide?: boolean }) {
  return (
    <div className="flex flex-col gap-5">
      {pages.map((p, i) => (
        <section key={i} aria-label={`Page ${i + 1}`} className={clsx("bg-paper shadow-xs ring-1 ring-line-strong", wide ? "px-6 py-10 md:px-20 md:py-16" : "px-7 py-8")}>
          {i === 0 ? (
            <div className="mb-6 border-b border-ink pb-4 text-center font-serif text-[14px] leading-relaxed">
              <p>{CASE_FILE.court}</p>
              <p className="italic">{CASE_FILE.caption}</p>
              <p className="text-muted">{CASE_FILE.docket}</p>
            </div>
          ) : null}
          <DocView body={p} mark={mark} className={wide ? "" : "text-[14px]"} />
          <p className="pt-8 text-center font-serif text-xs text-muted">{i + 1}</p>
        </section>
      ))}
    </div>
  );
}

function block(b: DocJSON, mark: string | null): ReactNode {
  const inside = inline(b, mark);
  if (b.type === "heading") {
    return b.attrs?.level === 1 ? <h2 className="pb-1 text-[1.45em] leading-tight font-semibold">{inside}</h2> : <h3 className="pt-2 text-[1.08em] font-semibold">{inside}</h3>;
  }
  if (b.type === "bulletList" || b.type === "orderedList") {
    const List = b.type === "bulletList" ? "ul" : "ol";
    return (
      <List className={clsx("flex flex-col gap-1.5 pl-6", b.type === "bulletList" ? "list-disc" : "list-decimal")}>
        {(b.content ?? []).map((li, i) => (
          <li key={i}>{(li.content ?? []).map((p, j) => (p.type === "paragraph" ? <Fragment key={j}>{inline(p, mark)}</Fragment> : <Fragment key={j}>{block(p, mark)}</Fragment>))}</li>
        ))}
      </List>
    );
  }
  return <p className="min-h-[1em]">{inside}</p>;
}

function inline(b: DocJSON, mark: string | null): ReactNode {
  if (mark) {
    const text = docText(b);
    const at = text.indexOf(mark);
    if (at >= 0) {
      return (
        <>
          {text.slice(0, at)}
          <mark data-passage className="rounded-xs bg-warn-soft px-0.5 text-ink shadow-[0_0_0_1px_var(--warn-line)]">
            {mark}
          </mark>
          {text.slice(at + mark.length)}
        </>
      );
    }
  }
  return (b.content ?? []).map((n, i) => {
    if (n.type === "hardBreak") return <br key={i} />;
    if (n.type !== "text") return <Fragment key={i}>{docText(n)}</Fragment>;
    const on = new Set(n.marks?.map((m) => m.type));
    let out: ReactNode = n.text;
    if (on.has("bold")) out = <strong className="font-semibold">{out}</strong>;
    if (on.has("italic")) out = <em>{out}</em>;
    if (on.has("underline")) out = <u>{out}</u>;
    return <Fragment key={i}>{out}</Fragment>;
  });
}
