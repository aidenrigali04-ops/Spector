import { clsx } from "clsx";
import type { ReactNode } from "react";

/* What a post is written with. Words from a court or a document are set in the serif, as everywhere on the site. */

/** The number in the text that points to a source beside it. */
export function Ref({ n }: { n: number }) {
  return (
    <sup className="ml-0.5 text-[0.68em] leading-none">
      <a href={`#source-${n}`} aria-label={`Source ${n}`} className="rounded-sm px-0.5 font-semibold text-cta-ink hover:underline">
        {n}
      </a>
    </sup>
  );
}

export interface Source {
  n: number;
  body: ReactNode;
}

/** Some of the text, and the sources for it: in the margin on a wide screen, straight after it on a narrow one. */
export function Row({ children, sources = [] }: { children: ReactNode; sources?: Source[] }) {
  return (
    <div className="post-row mt-6">
      <div className="post-words text-[18px] leading-[1.7] text-ink md:text-[19px]">{children}</div>
      {sources.length > 0 ? (
        <aside aria-label={sources.length === 1 ? `Source ${sources[0]!.n}` : `Sources ${sources[0]!.n} to ${sources.at(-1)!.n}`} className="space-y-3 text-[14.5px] leading-[1.55] text-ink-2 max-[1179px]:border-l-2 max-[1179px]:border-[#c9d6f5] max-[1179px]:pl-4 min-[1180px]:pt-1.5">
          {sources.map((s) => (
            <p key={s.n} id={`source-${s.n}`} className="post-note scroll-mt-28">
              <b className="mr-1.5 font-semibold text-cta-ink">{s.n}</b>
              {s.body}
            </p>
          ))}
        </aside>
      ) : null}
    </div>
  );
}

export function Part({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={`${id}-title`} id={id} className="scroll-mt-24 pt-14 md:pt-[72px]">
      <h2 id={`${id}-title`} className="max-w-[640px] text-[30px] leading-[1.12] font-medium tracking-[-0.035em] text-balance text-ink md:text-[40px]">
        {title}
      </h2>
      {children}
    </section>
  );
}

/** Something the court said, large enough to stop at. */
export function CourtSaid({ children, where }: { children: ReactNode; where: ReactNode }) {
  return (
    <figure className="my-12 max-w-[780px] md:my-16">
      <blockquote className="font-serif text-[27px] leading-[1.3] tracking-[-0.015em] text-balance text-ink md:text-[38px] md:leading-[1.24]">{children}</blockquote>
      <figcaption className="mt-5 text-[15px] text-ink-2">{where}</figcaption>
    </figure>
  );
}

/** Dates in the order they happened. */
export function Dates({ rows }: { rows: { when: string; what: ReactNode; last?: boolean }[] }) {
  return (
    <ol className="mt-9 border-t border-line-strong">
      {rows.map((r) => (
        <li key={r.when} className="grid gap-x-8 gap-y-1 border-b border-line-strong py-5 sm:grid-cols-[150px_minmax(0,1fr)] sm:items-baseline">
          <span className={clsx("text-[22px] font-medium tracking-[-0.03em]", r.last ? "text-cta-ink" : "text-[#66758c]")}>{r.when}</span>
          <span className="max-w-[58ch] text-[17px] leading-[1.6] text-ink">{r.what}</span>
        </li>
      ))}
    </ol>
  );
}

/** A list to work through on paper: numbered because the order matters. */
export function Checks({ title, rows }: { title: string; rows: { do: string; how: ReactNode; catches: string }[] }) {
  return (
    <div className="mt-10 rounded-[3px] bg-white px-5 py-9 shadow-[0_0_0_1px_rgb(16_34_54/0.05),0_2px_5px_rgb(10_25_70/0.08),0_40px_80px_-30px_rgb(10_34_120/0.35)] sm:px-11 sm:py-12">
      <p className="text-[24px] font-medium tracking-[-0.03em] text-ink">{title}</p>
      <ol className="mt-6">
        {rows.map((r, i) => (
          <li key={r.do} className="grid grid-cols-[34px_minmax(0,1fr)] gap-x-3 border-t border-line-strong py-5 sm:grid-cols-[44px_minmax(0,1fr)] sm:gap-x-4 sm:py-6">
            <span aria-hidden="true" className="text-[26px] leading-[1.1] font-medium tracking-[-0.03em] text-cta-ink">
              {i + 1}
            </span>
            <div>
              <h3 className="text-[19px] leading-[1.35] font-medium tracking-[-0.02em] text-ink">{r.do}</h3>
              <p className="mt-1.5 text-[16.5px] leading-[1.6] text-ink-2">{r.how}</p>
              <p className="mt-2 text-[15px] leading-[1.55] text-ink">
                <b className="font-semibold">Catches:</b> {r.catches}
              </p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
