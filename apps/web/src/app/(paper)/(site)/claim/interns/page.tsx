import type { Metadata } from "next";
import { KeepsEarly } from "@/components/shell/keeps-early";
import Link from "next/link";
import { siteButton } from "@/components/site/buttons";
import { ClosingCard } from "@/components/site/closing";
import { Soft } from "@/components/site/heading";
import { HowToClaimIntern, InternHero, InternOutcomes } from "@/components/site/intern-sections";
import { SITE_LINKS } from "@/components/site/links";
import { INTERN_PROFILE, ProfilePage } from "@/components/site/profile-page";
import { FaqSection, type Question } from "@/components/site/sections";
import { SiteFooter } from "@/components/site/site-footer";
import { SiteHeader } from "@/components/site/site-header";
import { SiteTheme } from "@/components/site/site-theme";
import { searchEnginesAllowed, siteUrl } from "@/lib/site-url";
import "@/components/site/site.css";

export const ensureStatic = "navigation";

const TITLE = "Claim your free intern profile | Spector";
const DESCRIPTION =
  "A free profile for law students: your studies, your interests and when you can start, where law firms can find you and invite you to interview.";

export function generateMetadata(): Metadata {
  return {
    metadataBase: siteUrl(),
    title: { absolute: TITLE },
    description: DESCRIPTION,
    alternates: { canonical: SITE_LINKS.claimIntern },
    robots: searchEnginesAllowed() ? { index: true, follow: true } : { index: false, follow: false },
    openGraph: { type: "website", siteName: "Spector", title: TITLE, description: DESCRIPTION, url: SITE_LINKS.claimIntern },
  };
}

const QUESTIONS: Question[] = [
  { q: "Is it really free?", a: "Yes. Profiles are free for every law student, and Spector never takes a share of what you earn." },
  { q: "Who is it for?", a: "Law students and recent graduates looking for an internship or a first job at a law firm." },
  {
    q: "Do you check my school?",
    a: "No. Your school and year are shown as you enter them. Firms can confirm them with you.",
  },
  { q: "Will I get an internship?", a: "We can’t promise one. Your page helps firms find you and makes it easy to reach you. The interview is yours." },
];

/** /claim/interns: the claim page for law students. Its buttons start sign-up as a law student. */
export default function ClaimInternPage() {
  return (
    <KeepsEarly page>
      <SiteTheme />
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[var(--z-overlay)] focus:rounded-md focus:bg-paper focus:px-3 focus:py-2 focus:shadow-raise">
        Skip to content
      </a>
      <SiteHeader />
      <main id="main">
        <InternHero />
        <div className="site-body">
          <InternOutcomes />
          <HowToClaimIntern />
          <FaqSection
            questions={QUESTIONS}
            title={
              <>
                Before <Soft>you claim.</Soft>
              </>
            }
            lead="The short version: it’s free, it’s yours, and nothing is public until you say so."
            prompt={{ title: "Ready when you are", body: "It takes about two minutes", href: SITE_LINKS.internSignUp, action: "Create intern profile" }}
          />
          <ClosingCard
            titleId="claim-end-title"
            title={
              <>
                Your first firm <Soft>is looking.</Soft>
              </>
            }
            lead="It takes about two minutes. Publish it when it’s ready."
            note="No card, and no fee when you’re hired."
            picture={<ProfilePage person={INTERN_PROFILE} compact />}
          >
            <Link href={SITE_LINKS.internSignUp} className={siteButton("primary", "mt-8")}>
              Create intern profile
            </Link>
          </ClosingCard>
        </div>
      </main>
      <SiteFooter />
    </KeepsEarly>
  );
}
