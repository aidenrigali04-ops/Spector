import "server-only";
import type { Token, Tokens } from "marked";
import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import { siteButton } from "../buttons";
import { AI_PAGES } from "../ai/pages";
import { PRODUCT_PAGES } from "../product/pages";
import { clausesIn } from "./clauses-in";
import { CopyClause } from "./copy-clause";
import { documentOf, idOf, openArticles, partsOf } from "./library";
import { curly, PILLARS, type Pillar } from "./sections";
import { Volumes } from "./volumes";

/*
 * Markdown, as the article page draws it. Beyond the usual:
 *   ```clause Balanced      wording to copy, under its name
 *   ```document             the whole form from content/library/documents, with its downloads
 *   ```next                 a sentence, and the part of Spector nearest the subject
 *   ```figure volumes       something to use, from FIGURES
 *   ![alt](/x.webp#1600x900 "caption")    a picture at its own size, with where and when it was taken
 */

/** A link within the site. An article that isn't out yet is only named. */
async function Inside({ href, children }: { href: string; children: ReactNode }) {
  return (await openArticles()).has(href) ? <Link href={href}>{children}</Link> : children;
}

const text = (s: string) => curly(s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&"));

export function Inline({ tokens = [] }: { tokens?: Token[] }): ReactNode {
  return tokens.map((t, i) => {
    switch (t.type) {
      case "strong":
        return <strong key={i}><Inline tokens={(t as Tokens.Strong).tokens} /></strong>;
      case "em":
        return <em key={i}><Inline tokens={(t as Tokens.Em).tokens} /></em>;
      case "codespan":
        return <code key={i}>{text((t as Tokens.Codespan).text)}</code>;
      case "br":
        return <br key={i} />;
      case "link": {
        const { href, tokens: inside } = t as Tokens.Link;
        const words = <Inline tokens={inside} />;
        if (!href.startsWith("/") && !href.startsWith("#")) return <a key={i} href={href} rel="noopener">{words}</a>;
        return <Inside key={i} href={href}>{words}</Inside>;
      }
      default: {
        const inner = (t as Tokens.Text).tokens;
        return <Fragment key={i}>{inner?.length ? <Inline tokens={inner} /> : text((t as Tokens.Text).text ?? "")}</Fragment>;
      }
    }
  });
}

function Table({ t }: { t: Tokens.Table }) {
  return (
    <div className="lib-table" tabIndex={0} role="region" aria-label={`Table: ${t.header.map((h) => h.text).filter(Boolean).join(", ")}`}>
      <table>
        <thead>
          <tr>{t.header.map((h, i) => <th key={i} scope="col"><Inline tokens={h.tokens} /></th>)}</tr>
        </thead>
        <tbody>
          {t.rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, k) => (k === 0 ? <th key={k} scope="row"><Inline tokens={c.tokens} /></th> : <td key={k}><Inline tokens={c.tokens} /></td>))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Picture({ t }: { t: Tokens.Image }) {
  const [src, size] = t.href.split("#");
  const [width, height] = (size ?? "1600x900").split("x").map(Number);
  return (
    <figure>
      {/* eslint-disable-next-line @next/next/no-img-element -- already sized and compressed. */}
      <img src={src} alt={text(t.text)} width={width} height={height} loading="lazy" decoding="async" />
      {t.title ? <figcaption>{text(t.title)}</figcaption> : null}
    </figure>
  );
}

/** The form itself, on paper, exactly as the Word and PDF files have it. */
function Document({ slug }: { slug: string }) {
  const source = documentOf(slug);
  if (!source) throw new Error(`No document called ${slug}`);
  const { intro, parts } = partsOf(source);
  return (
    <div className="lib-doc" id="document">
      <Downloads slug={slug} />
      <div className="lib-paper" tabIndex={0} role="region" aria-label="The whole document">
        <Prose tokens={intro} slug={slug} />
        {parts.map((p) => (
          <Fragment key={p.id}>
            <p className="lib-paper-head">{p.title}</p>
            <Prose tokens={p.tokens} slug={slug} />
          </Fragment>
        ))}
      </div>
      <ClauseGuides slug={slug} source={source} />
    </div>
  );
}

/** The clauses in the document that have a guide, and where each one is. */
async function ClauseGuides({ slug, source }: { slug: string; source: string }) {
  const articles = await openArticles();
  const found = clausesIn(slug, source).filter((c) => articles.has(`/clauses/${c.slug}`));
  if (!found.length) return null;
  return (
    <p className="lib-clauses">
      Read more about its{" "}
      {found.map((c, i) => (
        <Fragment key={c.slug}>
          {i === 0 ? "" : i < found.length - 1 ? ", " : " and "}
          <Link href={`/clauses/${c.slug}`}>{c.name}</Link>
          {c.section ? ` (section ${c.section})` : ""}
        </Fragment>
      ))}
      .
    </p>
  );
}

export function Downloads({ slug, look = "primary" }: { slug: string; look?: "primary" | "white" }) {
  return (
    <p className="lib-downloads">
      <a href={`/library/${slug}.docx`} download className={siteButton(look)}>
        Download for Word
      </a>
      <a href={`/library/${slug}.pdf`} download className={siteButton(look === "white" ? "glass" : "secondary")}>
        Download PDF
      </a>
    </p>
  );
}

/** Where a pillar's link goes. */
export const PAGES = { ...PRODUCT_PAGES, ...AI_PAGES };

export function Next({ pillar, children }: { pillar: Pillar; children?: ReactNode }) {
  const { ask, line, page, see } = PILLARS[pillar];
  return (
    <aside className="lib-next" aria-label="From Spector">
      <p className="lib-next-ask">{ask}</p>
      <p>{children ?? line}</p>
      <Link href={PAGES[page].path} className={siteButton("primary", "mt-5")}>
        {see}
      </Link>
    </aside>
  );
}

const FIGURES: Record<string, ReactNode> = { volumes: <Volumes /> };
function fail(message: string): never {
  throw new Error(message);
}

export function Prose({ tokens, slug, pillar = "Running a firm" }: { tokens: Token[]; slug: string; pillar?: Pillar }): ReactNode {
  return tokens.map((t, i) => {
    switch (t.type) {
      case "heading": {
        const h = t as Tokens.Heading;
        const H = h.depth === 3 ? "h3" : "h4";
        return <H key={i} id={idOf(h.text)}><Inline tokens={h.tokens} /></H>;
      }
      case "paragraph": {
        const p = t as Tokens.Paragraph;
        const only = p.tokens.length === 1 ? p.tokens[0]! : null;
        return only?.type === "image" ? <Picture key={i} t={only as Tokens.Image} /> : <p key={i}><Inline tokens={p.tokens} /></p>;
      }
      case "text":
        return <Inline key={i} tokens={[t]} />;
      case "list": {
        const l = t as Tokens.List;
        const L = l.ordered ? "ol" : "ul";
        return <L key={i} start={l.ordered && l.start !== 1 && l.start !== "" ? Number(l.start) : undefined}>{l.items.map((x, k) => <li key={k}><Prose tokens={x.tokens.filter((c) => c.type !== "space")} slug={slug} /></li>)}</L>;
      }
      case "table":
        return <Table key={i} t={t as Tokens.Table} />;
      case "blockquote":
        return <blockquote key={i}><Prose tokens={(t as Tokens.Blockquote).tokens} slug={slug} /></blockquote>;
      case "hr":
        return <hr key={i} />;
      case "code": {
        const { lang = "", text: body } = t as Tokens.Code;
        const [kind, ...name] = lang.split(" ");
        if (kind === "clause") return <CopyClause key={i} name={curly(name.join(" "))} text={curly(body)} />;
        if (kind === "document") return <Document key={i} slug={slug} />;
        if (kind === "figure") return <div key={i} className="lib-figure">{FIGURES[name.join(" ")] ?? fail(`No figure called ${name.join(" ")}`)}</div>;
        if (kind === "next") return <Next key={i} pillar={pillar}>{curly(body.trim()) || undefined}</Next>;
        return <pre key={i} tabIndex={0}><code>{body}</code></pre>;
      }
      default:
        return null;
    }
  });
}
