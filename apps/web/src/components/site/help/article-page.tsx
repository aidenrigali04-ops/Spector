import { clsx } from "clsx";
import Link from "next/link";
import { notFound } from "next/navigation";
import { siteButton } from "../buttons";
import { H2, SECTION_Y, Shell, Soft } from "../heading";
import { HeroPage } from "../hero-page";
import { SITE_LINKS } from "../links";
import { Clouds } from "../sky";
import { TextLink } from "../text-link";
import { GROUPS, HELP, helpAt, helpPath, picturesOf, said } from "./cards";
import { helpJsonLd } from "./seo";
import { HelpSteps } from "./steps";
import "./help.css";

/** One answer: the short one, then each step beside the product's own screen, what else to know, and what comes next. */
export function HelpArticlePage({ slug }: { slug: string }) {
  const a = helpAt(slug) ?? notFound();
  const { shots } = picturesOf(slug);
  const view = (s: { say: string; zoom?: number }, i: number) => ({ say: said(s.say), shot: shots[i]!, ...(s.zoom ? { zoom: s.zoom } : {}) });
  const next = a.next.flatMap((s) => helpAt(s) ?? []);
  return (
    <HeroPage
      data={helpJsonLd(a)}
      hero={
        <section aria-labelledby="page-title" className="help-hero">
          <Clouds name="pricing" className="help-sky" />
          <Shell className="relative">
            <nav aria-label="Breadcrumb" className="help-crumbs">
              <ol>
                <li>
                  <Link href={HELP}>Help</Link>
                </li>
                <li>
                  <Link href={`${HELP}#${a.group}`}>{GROUPS[a.group]}</Link>
                </li>
              </ol>
            </nav>
            <h1 id="page-title" className="help-title">
              How do I <em>{a.ask}?</em>
            </h1>
            <p className="help-lede">{a.short}</p>
            <HelpSteps steps={a.steps.map(view)} done={view(a.done, a.steps.length)} />
          </Shell>
          <Clouds name="pricing-front" className="help-bank" />
        </section>
      }
    >
      <section aria-labelledby="notes-title" className={SECTION_Y}>
        <Shell className="help-all">
          <h2 id="notes-title" className={H2}>
            Good <Soft>to know</Soft>
          </h2>
          <div>
            <dl className="help-notes">
              {a.notes.map((n) => (
                <div key={n.title}>
                  <dt>{n.title}</dt>
                  <dd>{n.body}</dd>
                </div>
              ))}
            </dl>
            <div className="help-next">
              {next.length ? (
                <p>
                  Next, how do I{" "}
                  {next.map((n, i) => (
                    <span key={n.slug}>
                      {i === 0 ? null : i === next.length - 1 ? " or " : ", "}
                      <TextLink href={helpPath(n.slug)}>{n.ask}</TextLink>
                    </span>
                  ))}
                  ?
                </p>
              ) : null}
              <div className="mt-7 flex flex-wrap gap-3">
                {a.practise ? (
                  <Link href={a.practise} className={siteButton("primary")}>
                    Practice in the sample firm
                  </Link>
                ) : null}
                <Link href={`${SITE_LINKS.contact}?about=problem`} className={siteButton(a.practise ? "secondary" : "primary", clsx())}>
                  Ask a person
                </Link>
              </div>
            </div>
          </div>
        </Shell>
      </section>
    </HeroPage>
  );
}
