import Link from "next/link";
import { AI_PAGES, AI_SLUGS } from "./ai/pages";
import { Shell } from "./heading";
import { SITE_LINKS, START_TRIAL } from "./links";
import { AUDIENCES, PRACTICES, PRODUCT_PAGES, PRODUCTS, type ProductSlug } from "./product/pages";
import { TOOL_LIST } from "./tools/tools";

const page = (s: ProductSlug) => ({ href: PRODUCT_PAGES[s].path, label: PRODUCT_PAGES[s].name });

/** Every public page, each once. */
const COLUMNS = [
  { title: "Product", links: PRODUCTS.map(page) },
  { title: "Legal AI", links: AI_SLUGS.map((s) => ({ href: AI_PAGES[s].path, label: AI_PAGES[s].name })) },
  { title: "Who it’s for", links: [...AUDIENCES.map(page), { href: SITE_LINKS.pricing, label: "Pricing" }, { href: SITE_LINKS.demo, label: "Sample firm" }] },
  { title: "Practice areas", links: PRACTICES.map(page) },
  {
    title: "Directory",
    links: [
      { href: SITE_LINKS.directory, label: "Find a lawyer" },
      { href: SITE_LINKS.checkLawyer, label: "Check a lawyer" },
      { href: SITE_LINKS.claim, label: "Lawyer profiles" },
      { href: SITE_LINKS.interns, label: "Find an intern" },
      { href: SITE_LINKS.claimIntern, label: "Intern profiles" },
    ],
  },
  {
    title: "Spector",
    links: [
      { href: SITE_LINKS.templates, label: "Legal templates" },
      { href: SITE_LINKS.citations, label: "Citation checker" },
      { href: SITE_LINKS.connect, label: "Spector in ChatGPT and Claude" },
      { href: SITE_LINKS.blog, label: "Blog" },
      { href: SITE_LINKS.contact, label: "Contact" },
      { href: SITE_LINKS.help, label: "Help" },
      ...TOOL_LIST.map((t) => ({ href: t.path, label: t.short })),
      { href: SITE_LINKS.startFree, label: START_TRIAL },
      { href: SITE_LINKS.signIn, label: "Sign in" },
    ],
  },
];

/** The footer: the closing card's blue carried to the end of the page, under the name set as wide as the column. */
export function SiteFooter({ samples = true }: { /** The page shows invented people; the directory shows real ones. */ samples?: boolean }) {
  return (
    <footer className="site-foot overflow-hidden pt-16 text-white md:pt-20">
      <Shell>
        <div className="grid grid-cols-2 gap-x-6 gap-y-10 lg:grid-cols-[1.75fr_repeat(6,1fr)]">
          <div className="col-span-2 lg:col-span-1">
            <Link href="/" className="inline-flex items-center gap-2.5 text-[19px] font-semibold tracking-[-0.025em]">
              {/* eslint-disable-next-line @next/next/no-img-element -- a fixed-size brand mark; no optimisation needed. */}
              <img src="/brand/spector-logo-white-112.png" alt="" width={30} height={30} loading="lazy" /> Spector
            </Link>
            <p className="mt-4 max-w-[19rem] text-[14.5px] leading-[1.6] text-white/90">
              The AI workspace for lawyers. Clients, matters and documents in one place, and every citation checked.
            </p>
          </div>
          {COLUMNS.map((c) => (
            <nav key={c.title} aria-label={c.title}>
              <p className="text-[13px] text-white/80">{c.title}</p>
              <ul className="mt-4 space-y-3">
                {c.links.map((l) => (
                  <li key={l.href}>
                    <Link href={l.href} className="text-[14.5px] text-white/95 underline-offset-4 hover:text-white hover:underline">
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
        <svg aria-hidden="true" viewBox="0 0 1176 330" className="mt-10 block w-full overflow-visible select-none md:mt-14">
          <defs>
            <linearGradient id="site-word" gradientUnits="userSpaceOnUse" x1="0" y1="20" x2="0" y2="326">
              <stop offset="0" stopColor="#fff" stopOpacity="0.3" />
              <stop offset="1" stopColor="#fff" stopOpacity="0" />
            </linearGradient>
          </defs>
          <text x="-4" y="262" textLength="1182" lengthAdjust="spacingAndGlyphs" fontSize="338" fontWeight="600" fill="url(#site-word)">
            Spector
          </text>
        </svg>
        <div className="-mt-3 flex flex-col gap-2 border-t border-white/20 py-6 text-[13px] text-white/90 md:-mt-5 md:flex-row md:justify-between md:gap-8">
          <p className="flex flex-wrap gap-x-5 gap-y-1">
            <span>© 2026 Spector</span>
            <Link href={SITE_LINKS.terms} className="underline-offset-4 hover:underline">
              Terms
            </Link>
            <Link href={SITE_LINKS.privacy} className="underline-offset-4 hover:underline">
              Privacy
            </Link>
          </p>
          <p>Spector is software for lawyers, not a law firm, and doesn&rsquo;t give legal advice.{samples ? " People and matters shown are samples." : null}</p>
        </div>
      </Shell>
    </footer>
  );
}
