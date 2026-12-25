import { clsx } from "clsx";
import Link from "next/link";
import { siteUrl } from "@/lib/site-url";
import { siteButton } from "../buttons";
import { H2, LEDE, SECTION_Y, Shell, Soft } from "../heading";
import { HeroPage } from "../hero-page";
import { SITE_LINKS } from "../links";
import { breadcrumbs, faqPage, jsonLd, SITE_PAGES } from "../site-pages";
import { ARTICLES } from "./articles";
import { cardOf, GROUPS, helpPath, inGroup } from "./cards";
import { HelpLookup } from "./lookup";
import { TROUBLE } from "./trouble";
import type { HelpGroup } from "./types";
import "./help.css";

/** Shown before anything is typed: what people do in their first week. */
export const ASKED_FIRST = ["add-a-client", "open-a-matter", "start-from-a-template", "get-an-agreement-signed", "check-citations", "invoice-my-time"];

/** One question to finish, every answer there is, and what to do when it isn't working (S22). */
export function HelpPage() {
  const { name, path, description } = SITE_PAGES.help;
  const url = new URL(path, siteUrl()).toString();
  return (
    <HeroPage data={jsonLd([{ "@type": "WebPage", name, description, url }, breadcrumbs([name, path]), faqPage(TROUBLE)])} hero={<HelpLookup cards={ARTICLES.map(cardOf)} first={ASKED_FIRST} />}>
      <section aria-labelledby="all-title" className={SECTION_Y}>
        <Shell className="help-all">
          <h2 id="all-title" className={H2}>
            How do I<Soft>…</Soft>
          </h2>
          <div>
            {(Object.keys(GROUPS) as HelpGroup[]).map((g) => (
              <section key={g} id={g} aria-labelledby={`${g}-title`} className="help-group">
                <h3 id={`${g}-title`}>{GROUPS[g]}</h3>
                <ul>
                  {inGroup(g).map((a) => (
                    <li key={a.slug}>
                      <Link href={helpPath(a.slug)}>{a.ask}</Link>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </Shell>
      </section>

      <section aria-labelledby="trouble-title" className="pb-16 md:pb-[68px]">
        <Shell className="help-all">
          <h2 id="trouble-title" className={H2}>
            When it <Soft>isn’t working</Soft>
          </h2>
          <div className="help-trouble">
            {TROUBLE.map(({ q, a }) => (
              <details key={q} name="trouble">
                <summary>{q}</summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </Shell>
      </section>

      <section aria-labelledby="stuck-title" className="pb-20 md:pb-28">
        <Shell>
          <div className="help-stuck">
            <div>
              <h2 id="stuck-title" className={H2}>
                Still stuck?
              </h2>
              <p className={clsx(LEDE, "mt-3 max-w-[44ch]")}>Tell us what you were doing and what happened. A person reads it and writes back.</p>
            </div>
            <div className="flex flex-wrap gap-3">
              <Link href={`${SITE_LINKS.contact}?about=problem`} className={siteButton("primary")}>
                Write to us
              </Link>
              <Link href={SITE_LINKS.demo} className={siteButton("secondary")}>
                Practice in the sample firm
              </Link>
            </div>
          </div>
        </Shell>
      </section>
    </HeroPage>
  );
}
