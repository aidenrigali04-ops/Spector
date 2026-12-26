import { clsx } from "clsx";
import type { ReactNode } from "react";
import type { PortalFirm } from "@/server/portal/client";
import { CARD, FirmFooter, FirmTheme, INK, MUTED } from "./firm-page";

/*
 * What every page of a firm's client portal stands in, as Settings previews it: the firm's bar in its own colour, the
 * page, and the firm's contact line.
 */

export function PortalFrame({ firm, account, narrow = false, children }: { firm: PortalFirm; account?: ReactNode; narrow?: boolean; children: ReactNode }) {
  const width = narrow ? "max-w-md" : "max-w-3xl";
  return (
    <FirmTheme brand={firm}>
      <header className="bg-[var(--brand)] text-[var(--brand-on)]">
        <div className={clsx("mx-auto flex min-h-16 w-full items-center justify-between gap-4 px-5 py-2", width)}>
          {firm.logo_on_brand ? (
            // eslint-disable-next-line @next/next/no-img-element -- a data URL from the firm's published kit
            <img src={firm.logo_on_brand} alt={firm.firm} className="h-9 w-auto max-w-[200px] object-contain object-left" />
          ) : (
            <p className="min-w-0 truncate text-lg font-semibold">{firm.firm}</p>
          )}
          {account}
        </div>
      </header>
      <main className={clsx("mx-auto w-full flex-1 px-5 py-8 sm:py-10", width)}>{children}</main>
      <FirmFooter brand={firm} className={width} />
    </FirmTheme>
  );
}

/** One thing to do, on a card of its own: signing in, or using a link. */
export function PortalCard({ title, said, children }: { title: string; said: ReactNode; children?: ReactNode }) {
  return (
    <section aria-labelledby="portal-title" className={clsx(CARD, "p-6 sm:p-8")}>
      <h1 id="portal-title" className="text-xl font-semibold">
        {title}
      </h1>
      <p className={clsx("mt-1.5 text-sm leading-6", MUTED)}>{said}</p>
      {children}
    </section>
  );
}

/** While it loads: its shape, nothing of any firm. */
export function PortalSkeleton() {
  return (
    <div aria-busy className="flex flex-1 flex-col">
      <span className="sr-only">Loading</span>
      <div className="h-16 bg-[#e3e6ec]" />
      <div className="mx-auto w-full max-w-md flex-1 px-5 py-8 sm:py-10">
        <div className="h-72 animate-pulse rounded-lg bg-white" />
      </div>
    </div>
  );
}

/** A page with no firm to draw it for: said plainly, nothing else shown. */
export function PlainPage({ title, said, children }: { title: string; said: string; children?: ReactNode }) {
  return (
    <main className={clsx("mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-3 px-6 text-center", INK)}>
      <h1 className="text-lg font-semibold">{title}</h1>
      <p className={clsx("text-sm leading-6", MUTED)}>{said}</p>
      {children}
    </main>
  );
}

/** An address no firm has published. */
export const NoPortal = () => <PlainPage title="There's no client portal here" said="Check the address your law firm gave you, or contact them another way." />;
