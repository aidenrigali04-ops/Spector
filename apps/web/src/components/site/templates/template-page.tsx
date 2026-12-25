import Link from "next/link";
import type { ReactNode } from "react";
import { siteButton } from "../buttons";
import { ClosingCard } from "../closing";
import { findArea, findPath, aLawyer } from "../find/areas";
import { H2, LEDE, SECTION_Y, Shell, Soft } from "../heading";
import { HeroPage } from "../hero-page";
import { SITE_LINKS, START_TRIAL, TRIAL_NOTE } from "../links";
import { Clouds } from "../sky";
import { exampleOf, openLibrary, pagesOf, sheetOf, signable, templatePath, textOf, type Template } from "./catalog";
import { firstPage } from "./first-pages";
import { Linked, LINK } from "./linked";
import { templateData } from "./meta";
import { FirstPage } from "./paper";
import { SignedCopy } from "./signed-copy";
import { Title } from "./title";
import { Workbench } from "./workbench";
import "./templates.css";

function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="grid gap-x-8 gap-y-2 border-t border-line-strong py-6 md:grid-cols-[180px_minmax(0,1fr)]">
      <dt className="text-[17px] leading-7 font-medium tracking-[-0.015em] text-ink">{name}</dt>
      <dd className="max-w-[60ch] space-y-2.5 text-[16.5px] leading-7 text-ink-2">{children}</dd>
    </div>
  );
}

/** One template (S18): the document to fill in, what to know before signing it, and what goes with it. */
export async function TemplatePage({ template: t }: { template: Template }) {
  const library = await openLibrary();
  const { fields, words } = textOf(t);
  const sheet = sheetOf(t);
  const pages = pagesOf(t);
  const area = findArea(t.area);
  const lawyer = area ? aLawyer(area) : "a lawyer";
  const others = t.with.map(library.find).filter((x): x is Template => Boolean(x));
  const sends = signable(t, sheet);
  // A lawyer's own paperwork: the reader is the lawyer.
  const own = t.shelf.slug === "law-office";
  return (
    <HeroPage
      data={templateData(t)}
      hero={
        <section aria-labelledby="page-title" className="tpl-hero">
          <Clouds name="pricing" className="tpl-sky" />
          <Shell className="text-white">
            <nav aria-label="Where this is" className="flex flex-wrap items-center gap-x-2 text-[15px] text-white/90">
              <Link href={SITE_LINKS.templates} className="rounded-sm underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
                Legal templates
              </Link>
              <span aria-hidden="true">/</span>
              <Link href={templatePath(t.shelf)} className="rounded-sm underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
                {t.shelf.name}
              </Link>
            </nav>
            <h1 id="page-title" className="mt-4 max-w-[20ch] text-[42px] leading-[1.02] font-medium tracking-[-0.045em] text-balance sm:text-[56px] xl:text-[64px]">
              <Title>{t.title}</Title>
            </h1>
            <p className="mt-4 max-w-[46ch] text-[17px] leading-[1.5] text-pretty text-white/95 md:text-[19px]">
              {t.use} {pages === 1 ? "One page" : `About ${pages} pages`}, free.
            </p>
          </Shell>
        </section>
      }
    >
      {/* flow-root: the desk reaches up into the clouds without taking the page's white with it. */}
      <Shell className="flow-root">
        <Workbench slug={t.slug} title={t.name} name={t.name} kind={t.kind} fields={fields} words={words} signable={sends} />
      </Shell>
      <div className="tpl-more">
        <section aria-labelledby="before-title" className={`${SECTION_Y} pt-20! md:pt-28!`}>
          <Shell className="grid gap-x-16 gap-y-9 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
            <div>
              <h2 id="before-title" className={H2}>
                Before <Soft>you use it</Soft>
              </h2>
              <p className="mt-5 max-w-[42ch] text-[14.5px] leading-6 text-muted">This is general information, not legal advice, and laws change. {own ? "Ethics rules differ by state, so read it against yours before you use it." : `For anything that matters, have ${lawyer} read it first.`}</p>
            </div>
            <dl className="border-b border-line-strong">
              {t.when.length ? (
                <Fact name="Use it when">
                  {t.when.map((x) => (
                    <p key={x}>
                      <Linked>{x}</Linked>
                    </p>
                  ))}
                </Fact>
              ) : null}
              {t.not.length ? (
                <Fact name="Use something else when">
                  {t.not.map((x) => (
                    <p key={x}>
                      <Linked>{x}</Linked>
                    </p>
                  ))}
                </Fact>
              ) : null}
              <Fact name="How it’s signed">
                <p>
                  <Linked>{t.sign}</Linked>
                </p>
              </Fact>
              {t.states.length ? (
                <Fact name="Where states differ">
                  {t.states.map((s) => (
                    <p key={s.state + s.note}>
                      <b className="font-medium text-ink">{s.state}</b> <Linked>{s.note}</Linked>
                    </p>
                  ))}
                </Fact>
              ) : null}
              {t.law.length ? (
                <Fact name="The law behind it">
                  {t.law.map((l) => (
                    <p key={l.cite}>
                      {l.about} (
                      <a href={l.url} className={LINK} rel="noopener">
                        {l.cite}
                      </a>
                      )
                    </p>
                  ))}
                </Fact>
              ) : null}
            </dl>
          </Shell>
        </section>
        {t.questions.length ? (
          <section aria-labelledby="questions-title" className={SECTION_Y}>
            <Shell className="grid gap-x-16 gap-y-8 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
              <h2 id="questions-title" className={H2}>
                Questions <Soft>people ask</Soft>
              </h2>
              <div className="space-y-8 lg:pt-2">
                {t.questions.map(({ q, a }) => (
                  <div key={q}>
                    <h3 className="text-[19px] leading-7 font-medium tracking-[-0.018em] text-ink">{q}</h3>
                    <p className={`${LEDE} mt-1.5 max-w-[66ch]`}>
                      <Linked>{a}</Linked>
                    </p>
                  </div>
                ))}
              </div>
            </Shell>
          </section>
        ) : null}
        {others.length ? (
          <section aria-labelledby="with-title" className={SECTION_Y}>
            <Shell>
              <h2 id="with-title" className={H2}>
                Goes with <Soft>it</Soft>
              </h2>
              <ul className="tpl-with">
                {others.slice(0, 3).map((o) => (
                  <li key={o.slug}>
                    <Link href={templatePath(o)}>
                      <FirstPage {...firstPage(o, 700)} />
                      <span className="tpl-with-name">{o.name}</span>
                      <span className="tpl-with-use">{o.use}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Shell>
          </section>
        ) : null}
        <ClosingCard
          titleId="closing-title"
          title={
            sends ? (
              <>
                Now get it <Soft>signed</Soft>
              </>
            ) : (
              own ? (
                <>
                  Less paperwork, <Soft>more practice</Soft>
                </>
              ) : (
                <>
                  Want someone <Soft>to read it?</Soft>
                </>
              )
            )
          }
          lead={
            sends
              ? "Bring it into Spector with your answers in place, send it to everyone who signs, and file the signed copy on the client’s record."
              : own
                ? "Spector keeps your clients, matters, documents and agreements in one place, and checks every citation before you file."
                : `Ask ${lawyer} to look at yours before it goes out. Every one we list has been checked against the state’s own record.`
          }
          note={sends || own ? TRIAL_NOTE : "Free to search, and the lawyer answers you directly."}
          picture={sends ? <SignedCopy name={t.name} /> : <FirstPage {...firstPage(t, 1500, exampleOf(sheet))} className="tpl-closing" />}
        >
          <div className="mt-7 flex flex-wrap gap-3">
            {sends || own ? (
              <Link href={SITE_LINKS.startFree} className={siteButton("primary")}>
                {START_TRIAL}
              </Link>
            ) : null}
            {own ? (
              <Link href={SITE_LINKS.demo} className={siteButton("secondary")}>
                See the sample firm
              </Link>
            ) : (
              <Link href={area ? findPath(area) : SITE_LINKS.directory} className={siteButton(sends ? "secondary" : "primary")}>
                Find {lawyer}
              </Link>
            )}
          </div>
        </ClosingCard>
      </div>
    </HeroPage>
  );
}
