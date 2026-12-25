import Link from "next/link";
import { siteButton } from "../buttons";
import { ClosingCard } from "../closing";
import { aLawyer, findArea, findPath } from "../find/areas";
import { H2, LEDE, SECTION_Y, Shell, Soft } from "../heading";
import { HeroPage } from "../hero-page";
import { SITE_LINKS, START_TRIAL, TRIAL_NOTE } from "../links";
import { Clouds } from "../sky";
import { Asked } from "./asked";
import { Book, type BookShelf } from "./book";
import { openLibrary, pagesOf, type Template } from "./catalog";
import { Cut } from "./cut";
import { Finder } from "./finder";
import { firstPage, FULL } from "./first-pages";
import { inSentence } from "./format";
import { SHELVES, type Shelf } from "./library";
import { LibraryState } from "./library-state";
import { libraryData, QUESTIONS } from "./meta";
import { SignedCopy } from "./signed-copy";
import { Title } from "./title";
import "./templates.css";

/** What stands in the library's hero: as wide a range as seven papers can show, the first in the middle. */
export const FRONT = ["residential-lease", "founders-agreement", "last-will", "federal-complaint", "tattoo-consent", "mutual-nda", "beehive-placement"];

/** The library (S18), or one shelf of it: the same book, open at that tab. */
export async function LibraryPage({ shelf }: { shelf?: Shelf }) {
  const library = await openLibrary();
  const start = shelf ?? SHELVES[0]!;
  const own = library.on(start);
  const standing = (shelf ? own : FRONT.map(library.find).filter((t): t is Template => Boolean(t))).slice(0, 7);
  const ready = [...new Set([...standing, own[0]!])];
  // The kind of lawyer most of the shelf's papers go to. The law office's own readers are lawyers.
  const count = (area: string) => own.filter((t) => t.area === area).length;
  const area = shelf && shelf.slug !== "law-office" ? findArea([...own].sort((a, b) => count(b.area) - count(a.area))[0]!.area) : undefined;
  const shelves: BookShelf[] = SHELVES.map((s) => ({
    slug: s.slug,
    name: s.name,
    lead: s.lead,
    groups: s.groups.flatMap((g) => {
      const items = g.texts.flatMap((source) => library.all.filter((t) => t.source === source)).map((t) => ({ slug: t.slug, name: t.name, pages: pagesOf(t) }));
      return items.length ? [{ name: g.name, items }] : [];
    }),
  }));
  return (
    <LibraryState entries={library.all.map((t) => ({ slug: t.slug, name: t.name, also: t.also.join(";"), use: t.use, shelf: t.shelf.slug }))} pages={Object.fromEntries(ready.map((t) => [t.slug, firstPage(t, t === own[0] ? FULL : undefined)]))}>
      <HeroPage
        data={libraryData(library, shelf)}
        hero={
          <Finder
            title={shelf ? <Title>{shelf.title}</Title> : <Title>What do you need in *writing?*</Title>}
            lead={shelf ? shelf.lead : "Legal templates in plain English. Fill one in, then download it in Word. Free."}
            standing={standing.map((t) => t.slug)}
            tries={shelf ? own.slice(0, 3).map((t) => t.also[0] ?? inSentence(t.name)) : ["roommate", "tattoo", "83(b)"]}
            back={
              shelf ? (
                <nav aria-label="Where this is" className="mb-3 text-[15px]">
                  <Link href={SITE_LINKS.templates} className="rounded-sm text-white/90 underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white">
                    All legal templates
                  </Link>
                </nav>
              ) : null
            }
          >
            <Clouds name="pricing" className="lib-sky" />
            <Clouds name="pricing-front" className="lib-bank" />
          </Finder>
        }
      >
        <section aria-labelledby="book-title" className={SECTION_Y}>
          <Shell>
            <h2 id="book-title" className={H2}>
              Every template, <Soft>by kind</Soft>
            </h2>
            <Book shelves={shelves} start={start.slug} />
          </Shell>
        </section>
        {shelf ? <Asked shelf={shelf} /> : <Said />}
        <ClosingCard
          titleId="closing-title"
          title={
            <>
              Yours to keep, <Soft>and to send</Soft>
            </>
          }
          lead="Bring a template into Spector and it joins your firm’s own. Pick a client, send it for signature, and the signed copy is filed for you."
          note={TRIAL_NOTE}
          picture={<SignedCopy />}
        >
          <div className="mt-7 flex flex-wrap gap-3">
            <Link href={SITE_LINKS.startFree} className={siteButton("primary")}>
              {START_TRIAL}
            </Link>
            {shelf?.slug === "law-office" ? (
              <Link href={SITE_LINKS.demo} className={siteButton("secondary")}>
                See the sample firm
              </Link>
            ) : (
              <Link href={area ? findPath(area) : SITE_LINKS.directory} className={siteButton("secondary")}>
                Find {area ? aLawyer(area) : "a lawyer"}
              </Link>
            )}
          </div>
        </ClosingCard>
      </HeroPage>
    </LibraryState>
  );
}

/** What makes these different, and what people ask before using one: once, on the library's own page. */
function Said() {
  return (
    <>
      <section aria-labelledby="cut-title" className={SECTION_Y}>
        <Shell className="grid gap-x-16 gap-y-9 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
          <div>
            <h2 id="cut-title" className={H2}>
              Say it <Soft>in fewer words</Soft>
            </h2>
            <p className={`${LEDE} mt-5 max-w-[38ch]`}>We leave out the words that never did anything, and put a note beside each part saying what it does.</p>
          </div>
          <Cut />
        </Shell>
      </section>
      <section aria-labelledby="questions-title" className={SECTION_Y}>
        <Shell className="grid gap-x-16 gap-y-9 lg:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
          <h2 id="questions-title" className={H2}>
            Before <Soft>you use one</Soft>
          </h2>
          <dl className="border-b border-line-strong">
            {QUESTIONS.map(({ q, a }) => (
              <div key={q} className="border-t border-line-strong py-6">
                <dt className="text-[19px] leading-7 font-medium tracking-[-0.018em] text-ink">{q}</dt>
                <dd className={`${LEDE} mt-1.5 max-w-[66ch]`}>{a}</dd>
              </div>
            ))}
          </dl>
        </Shell>
      </section>
    </>
  );
}
