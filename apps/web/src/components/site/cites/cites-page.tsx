import { siteUrl } from "@/lib/site-url";
import { Clouds } from "../sky";
import { HeroPage } from "../hero-page";
import { HERO_LEDE, Turn } from "../product/shell";
import { breadcrumbs, faqPage, jsonLd, SITE_PAGES } from "../site-pages";
import { CitesHero } from "./cites-hero";
import { WholeBrief } from "./brief";
import { FourQuestions } from "./four";
import { CITES_QUESTIONS, CitesClosing, CitesQuestions } from "./questions";
import { YearShelf } from "./year";
import { MATA_ORDER, SAMPLE_BRIEF, SAMPLE_CITE, sampleFindings } from "./sample";
import "./cites.css";

/*
 * /citation-checker (S21): one citation against the page it names, then a whole brief, what Spector asks on top of
 * that, which volumes came out in a year, and what a yes here does and doesn't mean.
 */
export function CitesPage() {
  const [sample] = sampleFindings(SAMPLE_CITE);
  const { name, path, description } = SITE_PAGES.citations;
  const app = {
    "@type": "WebApplication",
    name: "Spector citation checker",
    description,
    url: new URL(path, siteUrl()).toString(),
    applicationCategory: "BusinessApplication",
    operatingSystem: "Any",
    isAccessibleForFree: true,
    offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
  };
  return (
    <HeroPage
      data={jsonLd([app, breadcrumbs([name, path]), faqPage(CITES_QUESTIONS)])}
      hero={
        <section aria-labelledby="page-title" className="cloud-hero cites-hero">
          <Clouds name="pricing" className="cloud-sky" />
          <CitesHero
            sample={sample!}
            sampleText={SAMPLE_CITE}
            story={
              <>
                <a href={MATA_ORDER} target="_blank" rel="noreferrer" className="cites-link">
                  A chatbot made it up
                </a>{" "}
                for a 2023 court filing.
              </>
            }
          >
            <h1 id="page-title" className="text-[38px] leading-[1.04] font-semibold tracking-[-0.04em] text-balance text-white sm:text-[50px] lg:text-[62px]">
              A free legal citation checker that goes to the <Turn>shelf</Turn>
            </h1>
            <p className={`${HERO_LEDE} mt-4 max-w-[72ch]`}>Type a citation. We open the volume and show whose case is on that page.</p>
          </CitesHero>
          <Clouds name="pricing-front" className="cloud-bank" />
        </section>
      }
    >
      <WholeBrief sampleText={SAMPLE_BRIEF} sample={sampleFindings(SAMPLE_BRIEF)} />
      <FourQuestions />
      <YearShelf />
      <CitesQuestions />
      <CitesClosing />
    </HeroPage>
  );
}
