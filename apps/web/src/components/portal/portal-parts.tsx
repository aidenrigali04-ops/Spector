import { clsx } from "clsx";
import { BRAND_LINK, MUTED } from "./firm-page";

/* What more than one of the portal's signed-in pages is made of. */

/** At the end of the firm's bar, on any page but the first. */
export function BackToPortal({ address }: { address: string }) {
  return (
    <a
      href={`/portal/${address}`}
      className="-mr-2 inline-flex min-h-11 shrink-0 items-center rounded-md px-2 text-[15px] font-semibold underline-offset-[3px] outline-offset-[-2px] outline-current hover:underline focus-visible:outline-2"
    >
      Back to your portal
    </a>
  );
}

export function SectionTitle({ id, children }: { id?: string; children: React.ReactNode }) {
  return (
    <h2 id={id} className="text-[clamp(24px,2.4vw,28px)] leading-tight font-semibold tracking-[-0.015em] text-balance break-words">
      {children}
    </h2>
  );
}

/** They haven't read it yet. */
export const NewChip = () => <span className="rounded-[5px] bg-[var(--brand-soft)] px-2 text-sm leading-6 font-semibold text-[var(--brand-soft-text)]">New</span>;

/** Something the firm told them: when, and its words. `useSeen` finds it by its id. */
export function Update({ update: u, date, by, latest = false }: { update: { id: string; body: string; sent_at: string; seen: boolean }; date: string; by?: string | null; latest?: boolean }) {
  return (
    <div data-update={u.id} className={clsx("flex gap-x-7 gap-y-2 max-sm:flex-col", latest ? "py-5.5" : "py-4.5")}>
      <p className={clsx("flex shrink-0 items-start gap-2.5 sm:w-[116px] sm:flex-col sm:gap-1", latest ? "font-semibold" : MUTED)}>
        <time dateTime={u.sent_at}>{date}</time>
        {u.seen ? null : <NewChip />}
      </p>
      <div className="min-w-0 max-w-[68ch] flex-1">
        <p className={clsx("break-words whitespace-pre-line text-pretty", latest ? "text-[19px] leading-[1.55]" : "text-[17px] leading-relaxed")}>{u.body}</p>
        {by ? <p className={clsx("mt-2 break-words", MUTED)}>{by}</p> : null}
      </div>
    </div>
  );
}

/** What's behind a fold: older ones, opened by saying how many. */
export function Earlier({ said, children }: { said: string; children: React.ReactNode }) {
  return (
    <details>
      <summary className={clsx("flex min-h-11 w-fit cursor-pointer items-center", BRAND_LINK)}>{said}</summary>
      {children}
    </details>
  );
}
