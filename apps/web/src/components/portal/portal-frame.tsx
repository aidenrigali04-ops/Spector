import { clsx } from "clsx";
import type { ReactNode, Ref } from "react";
import type { PortalFirm } from "@/server/portal/client";
import { FirmTheme, INK, MUTED } from "./firm-page";
import { SignedLetter } from "./portal-pictures";

/*
 * What every page of a firm's client portal stands in, in the firm's own colour. Signed in: the firm's bar, the page and
 * the firm's contact line. At the door (signing in, or using a link): the firm on one side and the one thing to do on
 * the other, or above each other on a phone.
 */

export const EDGES = "px-5 md:px-10";
const WIDTH = "mx-auto w-full max-w-[1120px]";

export function PortalFrame({
  firm,
  right,
  hero,
  ref,
  children,
}: {
  firm: PortalFirm;
  /** At the end of the firm's bar: who's signed in, or the way back. */
  right?: ReactNode;
  /** What the page opens with, on the firm's colour. The page's first card overlaps the end of it. */
  hero?: ReactNode;
  ref?: Ref<HTMLDivElement>;
  children: ReactNode;
}) {
  return (
    <FirmTheme brand={firm} ref={ref}>
      <header className={clsx("bg-[var(--brand)] text-[var(--brand-on)]", EDGES, hero && "pb-32")}>
        <div className={WIDTH}>
          <div className="flex min-h-[76px] items-center justify-between gap-4 py-2">
            <FirmName firm={firm} className="line-clamp-2 min-w-0 text-lg leading-tight sm:text-xl" />
            {right}
          </div>
          {hero}
        </div>
      </header>
      <main className={clsx("relative flex-1 pb-18", EDGES, hero ? null : "pt-7 md:pt-14")}>
        <div className={clsx(WIDTH, hero && "-mt-[88px]")}>{children}</div>
      </main>
      <PortalFooter firm={firm} className={clsx("border-t border-[#dfe3ea] pt-6 pb-8", EDGES)} />
    </FirmTheme>
  );
}

/** One thing to do before they're in: signing in, or using a link. */
export function PortalDoor({ firm, title, said, children }: { firm: PortalFirm; title: string; said: ReactNode; children?: ReactNode }) {
  return (
    <FirmTheme brand={firm}>
      <div className="flex flex-1 flex-col md:flex-row">
        <div className="flex flex-col overflow-hidden bg-[var(--brand)] px-5 pt-6 text-[var(--brand-on)] max-md:h-[236px] max-md:shrink-0 md:w-[44%] md:px-10 md:pt-12 xl:px-14">
          <FirmName firm={firm} className="line-clamp-3 text-[26px] leading-[1.1] tracking-[-0.02em] md:text-[clamp(28px,3.2vw,40px)]" />
          <p className="mt-2.5 max-w-[30ch] text-[17px] leading-snug md:text-lg">Your agreements, documents and updates, in one place.</p>
          {/* Standing on the panel's end, which cuts it off; from the top of its place when there's less room than it needs. */}
          <div className="mt-5 flex min-h-0 flex-1 flex-col items-end md:mt-10 md:min-h-[260px] md:items-center">
            <SignedLetter className="w-[min(100%,300px)] shrink-0 md:mt-auto md:w-[118%] md:max-w-[560px] lg:w-full" />
          </div>
        </div>
        <div className="flex flex-1 flex-col px-5 md:px-8">
          <main className="mx-auto flex w-full max-w-[420px] flex-1 flex-col pt-8 pb-10 md:justify-center md:py-14">
            <h1 className="text-[clamp(28px,3vw,36px)] leading-[1.12] font-semibold tracking-[-0.02em] text-balance">{title}</h1>
            <p className="mt-3 text-[17px] leading-relaxed text-pretty text-[#3d4556]">{said}</p>
            {children}
          </main>
          <PortalFooter firm={firm} named={false} className="pb-8" width="mx-auto w-full max-w-[420px]" />
        </div>
      </div>
    </FirmTheme>
  );
}

/** Under what there is to do at the door: where help comes from. */
export function DoorHelp({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mt-8 border-t border-[#dfe3ea] pt-5 leading-relaxed text-[#3d4556]">
      <p className={clsx("font-semibold", INK)}>{title}</p>
      <p className="text-pretty">{children}</p>
    </div>
  );
}

export function FirmName({ firm, className }: { firm: PortalFirm; className: string }) {
  if (firm.logo_on_brand) {
    // eslint-disable-next-line @next/next/no-img-element -- a data URL from the firm's published kit
    return <img src={firm.logo_on_brand} alt={firm.firm} className="h-10 w-auto max-w-[220px] min-w-0 self-start object-contain object-left" />;
  }
  return <p className={clsx("font-semibold", className)}>{firm.firm}</p>;
}

/** The firm's own words, and its privacy policy. */
export function PortalFooter({ firm, named = true, className, width = WIDTH }: { firm: PortalFirm; named?: boolean; className: string; width?: string }) {
  if (!named && !firm.footer && !firm.privacy_url) return null;
  return (
    <footer className={clsx("text-[15px] leading-6", MUTED, className)}>
      <div className={clsx("flex flex-wrap gap-x-8 gap-y-1.5", width)}>
        {named ? <p className={clsx("font-semibold", INK)}>{firm.firm}</p> : null}
        {firm.footer ? <p className="whitespace-pre-line">{firm.footer}</p> : null}
        {firm.privacy_url ? (
          <a href={firm.privacy_url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
            Privacy policy
          </a>
        ) : null}
      </div>
    </footer>
  );
}

/** While it loads: its shape, nothing of any firm. */
export function PortalSkeleton() {
  return (
    <div aria-busy className="flex flex-1 flex-col">
      <span className="sr-only">Loading</span>
      <div className="h-[236px] bg-[#e3e6ec]" />
      <div className={clsx("flex-1 pt-8", EDGES)}>
        <div className={clsx("flex animate-pulse flex-col gap-4", WIDTH)}>
          <div className="h-9 w-3/5 max-w-sm rounded-md bg-[#eceef2]" />
          <div className="h-5 w-4/5 max-w-lg rounded-md bg-[#eceef2]" />
          <div className="mt-4 h-40 rounded-lg bg-[#eceef2]" />
        </div>
      </div>
    </div>
  );
}

/** A page with no firm to draw it for: said plainly, nothing else shown. */
export function PlainPage({ title, said, children }: { title: string; said: string; children?: ReactNode }) {
  return (
    <main className={clsx("mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-3 px-6 text-center", INK)}>
      <h1 className="text-2xl font-semibold tracking-[-0.015em] text-balance">{title}</h1>
      <p className={clsx("text-[17px] leading-relaxed text-pretty", MUTED)}>{said}</p>
      {children}
    </main>
  );
}

/** An address no firm has published. */
export const NoPortal = () => <PlainPage title="There's no client portal here" said="Check the address your law firm gave you, or contact them another way." />;
