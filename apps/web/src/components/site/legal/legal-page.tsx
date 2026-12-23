import type { Metadata } from "next";
import Link from "next/link";
import { SitePage } from "@/components/directory/site-page";
import { searchEnginesAllowed, siteUrl } from "@/lib/site-url";
import { Shell } from "../heading";
import { blanksIn, LEGAL_DOCUMENTS, type Block, type LegalDocument } from "./documents";
import { EFFECTIVE } from "./facts";

export function legalMetadata({ slug, title, description }: LegalDocument): Metadata {
  return {
    metadataBase: siteUrl(),
    title: { absolute: `${title} | Spector` },
    description,
    alternates: { canonical: `/${slug}` },
    robots: EFFECTIVE && searchEnginesAllowed() ? { index: true, follow: true } : { index: false, follow: false },
    openGraph: { type: "website", siteName: "Spector", title, description, url: `/${slug}` },
  };
}

/** The words, with anything still to be supplied marked. */
function Words({ children }: { children: string }) {
  return children.split(/(\[\[.+?\]\])/).map((part, i) =>
    part.startsWith("[[") ? (
      <mark key={i} className="rounded-[3px] bg-[#ffedb8] box-decoration-clone px-1.5 py-0.5 text-[#5c4300]">
        {part.slice(2, -2)}
      </mark>
    ) : (
      part
    ),
  );
}

function BlockView({ block }: { block: Block }) {
  if (typeof block === "string")
    return (
      <p>
        <Words>{block}</Words>
      </p>
    );
  if ("list" in block)
    return (
      <ul className="list-disc space-y-2 pl-6 marker:text-[#7b879a]">
        {block.list.map((x) => (
          <li key={x}>
            <Words>{x}</Words>
          </li>
        ))}
      </ul>
    );
  return (
    <dl className="border-t border-line-strong">
      {block.rows.map(([k, v]) => (
        <div key={k} className="grid gap-x-6 gap-y-0.5 border-b border-line-strong py-4 sm:grid-cols-[176px_minmax(0,1fr)]">
          <dt className="font-semibold">{k}</dt>
          <dd>
            <Words>{v}</Words>
          </dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * The Terms and the Privacy policy: the words on one long sheet, set in the serif documents get, with what each part
 * comes to in the margin beside it. Someone in a hurry reads down the margin.
 */
export function LegalPage({ doc }: { doc: LegalDocument }) {
  const other = LEGAL_DOCUMENTS.find((d) => d !== doc)!;
  const blanks = blanksIn(doc).length;
  return (
    <SitePage>
      <Shell className="pt-14 pb-24 md:pt-20 md:pb-32">
        <header className="lg:grid lg:grid-cols-[300px_minmax(0,1fr)] lg:gap-16">
          <div aria-hidden="true" className="max-lg:hidden" />
          <div>
            <h1 className="text-[44px] leading-[1.02] font-medium tracking-[-0.045em] text-ink md:text-[68px]">{doc.title}</h1>
            <p className="mt-5 max-w-[34ch] text-[20px] leading-[1.45] tracking-[-0.015em] text-ink-2 md:text-[23px]">{doc.lede}</p>
            <p className="mt-6 text-[15.5px] text-ink-2">
              {EFFECTIVE ? `In effect from ${EFFECTIVE}.` : "Not in effect yet."} See also the{" "}
              <Link href={`/${other.slug}`} className="font-medium text-cta-ink underline decoration-cta-line underline-offset-4 hover:decoration-current">
                {other.title}
              </Link>
              .
            </p>
            {EFFECTIVE ? null : (
              <p role="note" className="mt-7 max-w-[62ch] rounded-md bg-[#fff6dc] px-5 py-4 text-[15.5px] leading-6 text-[#5c4300]">
                <b className="font-semibold">This is a draft.</b> A lawyer hasn&rsquo;t reviewed it, and nobody is bound by it. {blanks} {blanks === 1 ? "place is" : "places are"} still to be filled in, marked like <mark className="rounded-[3px] bg-[#ffe08a] px-1.5 text-[#5c4300]">this</mark>.
              </p>
            )}
          </div>
        </header>

        <article className="legal-sheet mt-12 md:mt-16" aria-label={doc.title}>
          {doc.sections.map((s, i) => (
            <section key={s.id} id={s.id} aria-labelledby={`${s.id}-title`} className="scroll-mt-16 lg:grid lg:grid-cols-[300px_minmax(0,1fr)] lg:gap-16">
              <p className="text-[18px] leading-[1.4] font-medium tracking-[-0.02em] text-balance text-cta-ink max-lg:px-6 max-lg:pt-10 max-lg:pb-4 sm:max-lg:px-12 lg:pt-[62px] lg:text-right">
                <span className="sr-only">In short: </span>
                {s.short}
              </p>
              <div className="legal-words px-6 pb-10 sm:px-12 lg:px-16 lg:pt-14 lg:pb-2">
                <h2 id={`${s.id}-title`} className="font-serif text-[25px] leading-tight font-semibold tracking-[-0.02em] text-ink md:text-[29px]">
                  {i + 1}. {s.title}
                </h2>
                <div className="mt-4 max-w-[66ch] space-y-4 font-serif text-[17px] leading-[1.7] text-ink md:text-[18px]">
                  {s.body.map((b, k) => (
                    <BlockView key={k} block={b} />
                  ))}
                </div>
              </div>
            </section>
          ))}
        </article>
        <p className="mt-8 max-w-[62ch] text-[14.5px] leading-6 text-muted lg:ml-[364px]">The notes in blue are there to help. The numbered words are what counts.</p>
      </Shell>
    </SitePage>
  );
}
