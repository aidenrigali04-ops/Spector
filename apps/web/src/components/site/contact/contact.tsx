import Link from "next/link";
import { siteUrl } from "@/lib/site-url";
import { H2, SECTION_Y, Shell, Soft } from "../heading";
import { HeroPage } from "../hero-page";
import { PRICE, SITE_LINKS, TRIAL_DAYS } from "../links";
import { PRODUCT_PAGES } from "../product/pages";
import { breadcrumbs, jsonLd, SITE_PAGES } from "../site-pages";
import { ContactHero } from "./letter";

/** What people would otherwise have to wait a day to hear. */
const ANSWERS = [
  {
    q: "What does it cost?",
    a: `$${PRICE} a month for one lawyer, after ${TRIAL_DAYS} days free. A firm’s price depends on how many of you there are, so that one is worth a letter.`,
    href: SITE_LINKS.pricing,
    link: "See what’s in the price",
  },
  {
    q: "Can I look around first?",
    a: "Yes. There’s a sample firm with clients, cases and drafts already in it. You don’t need an account.",
    href: SITE_LINKS.demo,
    link: "Open the sample firm",
  },
  {
    q: "Is my clients’ information safe?",
    a: "Read who can see it, which companies help us run Spector, and what we haven’t finished yet.",
    href: PRODUCT_PAGES.security.path,
    link: "Read about security",
  },
  {
    q: "I need a lawyer. Can you help?",
    a: "We make software, so we can’t advise you or choose for you. You can search by problem and place, and ask a lawyer for a consultation.",
    href: SITE_LINKS.directory,
    link: "Find a lawyer",
  },
  {
    q: "I’m a lawyer. How do I get listed?",
    a: "Create a profile. It’s free, and we check your bar admission before it’s in the directory.",
    href: SITE_LINKS.claimSignUp,
    link: "Create free profile",
  },
] as const;

export function ContactPage() {
  const { name, path, description } = SITE_PAGES.contact;
  const url = new URL(path, siteUrl()).toString();
  const about = { "@type": "Organization", name: "Spector", url: siteUrl().toString() };
  return (
    <HeroPage data={jsonLd([{ "@type": "ContactPage", name: "Contact Spector", description, url, about }, breadcrumbs([name, path])])} hero={<ContactHero />} samples={false}>
      <section aria-labelledby="answers-title" className={SECTION_Y}>
        <Shell>
          <h2 id="answers-title" className={H2}>
            You may not <Soft>have to write.</Soft>
          </h2>
          <ul className="mt-9 border-t border-line-strong md:mt-12">
            {ANSWERS.map((x) => (
              <li key={x.q} className="grid gap-x-12 gap-y-2 border-b border-line-strong py-7 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:py-8">
                <h3 className="text-[22px] leading-[1.25] font-medium tracking-[-0.028em] text-ink md:text-[26px]">{x.q}</h3>
                <p className="max-w-[60ch] text-[16px] leading-[1.65] text-ink-2">
                  {x.a}{" "}
                  <Link href={x.href} className="font-medium whitespace-nowrap text-cta-ink underline decoration-[#9db2e8] underline-offset-4 hover:decoration-cta">
                    {x.link}
                  </Link>
                </p>
              </li>
            ))}
          </ul>
        </Shell>
      </section>
    </HeroPage>
  );
}
