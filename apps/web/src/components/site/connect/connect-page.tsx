import { H2, Shell, Soft } from "../heading";
import { SiteFooter } from "../site-footer";
import { SiteHeader } from "../site-header";
import { SiteTheme } from "../site-theme";
import "../site.css";
import { ConnectSetup } from "./connect-setup";

/** What a lawyer wants to know before pasting a link into their assistant, each in a sentence or two. */
const notes = (keptDays: number) => [
  {
    q: "What Spector sees and keeps",
    a: `Only the text your assistant sends to be checked. It is kept for ${keptDays} days so you can read the result again, then deleted. It is never used to train a model.`,
  },
  {
    q: "What it checks",
    a: "Whether each case exists, its name, court and year, the page cited, every quotation word for word, and whether the case supports the point it is cited for.",
  },
  {
    q: "What it does not do",
    a: "It does not check every reply by itself: your assistant checks when you ask, or when you tell it to always. It corrects misquotes and flags what a source does not support. It never rewrites your argument, and it is not a citator.",
  },
];

export function ConnectPage({ keptDays }: { /** Days a check is kept (`retentionDays`). */ keptDays: number }) {
  return (
    <>
      <SiteTheme />
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[var(--z-overlay)] focus:rounded-md focus:bg-paper focus:px-3 focus:py-2 focus:shadow-raise">
        Skip to content
      </a>
      <SiteHeader overHero={false} />
      <main id="main">
        <div className="site-body">
          <Shell className="pt-28 pb-20 md:pt-36 md:pb-28">
            <header className="max-w-[820px]">
              <h1 className="text-balance text-[40px] leading-[1.04] font-medium tracking-[-0.045em] text-ink md:text-[60px]">
                Add Spector to <Soft>your AI assistant.</Soft>
              </h1>
              <p className="mt-5 max-w-[46ch] text-[19px] leading-[1.5] tracking-[-0.012em] text-ink-2 md:text-[21px]">
                It checks every citation before you rely on it. Free for 7 days. No account, nothing to install.
              </p>
            </header>

            <ConnectSetup />

            <section aria-labelledby="notes-title" className="mt-20 md:mt-28">
              <h2 id="notes-title" className={H2}>
                Before you <Soft>paste it.</Soft>
              </h2>
              <dl className="mt-9 border-t border-line-strong md:mt-12">
                {notes(keptDays).map((n) => (
                  <div key={n.q} className="grid gap-x-12 gap-y-2 border-b border-line-strong py-7 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:py-8">
                    <dt className="text-[22px] leading-[1.25] font-medium tracking-[-0.028em] text-ink md:text-[26px]">{n.q}</dt>
                    <dd className="max-w-[60ch] text-[16px] leading-[1.65] text-ink-2">{n.a}</dd>
                  </div>
                ))}
              </dl>
            </section>
          </Shell>
        </div>
      </main>
      <SiteFooter samples={false} />
    </>
  );
}
