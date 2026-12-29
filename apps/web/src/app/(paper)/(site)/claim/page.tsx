import type { Metadata } from "next";
import { KeepsEarly } from "@/components/shell/keeps-early";
import Link from "next/link";
import { siteButton } from "@/components/site/buttons";
import { ClaimHero, ClaimOutcomes, HowToClaim } from "@/components/site/claim-sections";
import { ClosingCard } from "@/components/site/closing";
import { Soft } from "@/components/site/heading";
import { SITE_LINKS } from "@/components/site/links";
import { ProfilePage } from "@/components/site/profile-page";
import { FaqSection, type Question } from "@/components/site/sections";
import { SiteFooter } from "@/components/site/site-footer";
import { SiteHeader } from "@/components/site/site-header";
import { SiteTheme } from "@/components/site/site-theme";
import { searchEnginesAllowed, siteUrl } from "@/lib/site-url";
import "@/components/site/site.css";

export const ensureStatic = "navigation";

const TITLE = "Claim your free lawyer profile | Spector";
const DESCRIPTION =
  "A free profile in Spector's directory of lawyers: your practice areas, bar admissions and how to reach you, with consultation requests sent straight to your workspace.";

export function generateMetadata(): Metadata {
  return {
    metadataBase: siteUrl(),
    title: { absolute: TITLE },
    description: DESCRIPTION,
    alternates: { canonical: "/claim" },
    robots: searchEnginesAllowed() ? { index: true, follow: true } : { index: false, follow: false },
    openGraph: { type: "website", siteName: "Spector", title: TITLE, description: DESCRIPTION, url: "/claim" },
  };
}

const QUESTIONS: Question[] = [
  { q: "Is it really free?", a: "Yes. Profiles are free for every lawyer. Spector never charges per lead or takes a share of fees." },
  {
    q: "Do I have to use Spector for my practice?",
    a: "No. The profile is free on its own, and consultation requests reach you either way. If you want the workspace too, it’s free for 7 days.",
  },
  {
    q: "How is my bar admission verified?",
    a: "You give your state and bar number. We check them against the state bar's public records before your profile is listed.",
  },
  {
    q: "What about my state’s advertising rules?",
    a: "As you write, Spector points out words your state’s rules cover, like “specialist” or a promise about results. Your page adds the sentences some states ask for, and every version you publish is kept for your records. What it says is still up to you.",
  },
  {
    q: "Can my firm see or change my profile?",
    a: "Colleagues at your firm can see it, and your firm can ask to approve profiles before they're published. Only you can edit yours.",
  },
  { q: "What if I change firms?", a: "Your profile is yours. When you leave a firm, its published copy comes down and the profile stays with you to publish again." },
];

/** /claim: the pitch to lawyers (S1), built like the landing page. Its button starts sign-up in claim mode. */
export default function ClaimPage() {
  return (
    <KeepsEarly page>
      <SiteTheme />
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[var(--z-overlay)] focus:rounded-md focus:bg-paper focus:px-3 focus:py-2 focus:shadow-raise">
        Skip to content
      </a>
      <SiteHeader />
      <main id="main">
        <ClaimHero />
        <div className="site-body">
          <ClaimOutcomes />
          <HowToClaim />
          <FaqSection
            questions={QUESTIONS}
            title={
              <>
                Before <Soft>you claim.</Soft>
              </>
            }
            lead="The short version: it’s free, it’s yours, and nothing is public until you say so."
            prompt={{ title: "Ready when you are", body: "It takes about two minutes", href: SITE_LINKS.claimSignUp, action: "Create free profile" }}
          />
          <ClosingCard
            titleId="claim-end-title"
            title={
              <>
                Your next client <Soft>is searching.</Soft>
              </>
            }
            lead="It takes about two minutes. Publish it when it’s ready."
            note="No card, no fee per lead, and it’s yours if you change firms."
            picture={<ProfilePage compact />}
          >
            <Link href={SITE_LINKS.claimSignUp} className={siteButton("primary", "mt-8")}>
              Create free profile
            </Link>
          </ClosingCard>
        </div>
      </main>
      <SiteFooter />
    </KeepsEarly>
  );
}
