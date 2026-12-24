"use client";

import { clsx } from "clsx";
import { ArrowDown, ArrowUp, CircleCheck, Search } from "lucide-react";
import Link from "next/link";
import { createContext, useContext, type ReactNode } from "react";
import { ProductLogo, type Product } from "@/components/brand/logos";
import { EmptyState, Input } from "@/components/ui";
import { useDayOfMonth } from "@/lib/use-day-of-month";
import type { FirstStep } from "@/components/site/links";
import type { NotifyOptions } from "@/components/shell/shell-context";

/** Where the demo lives; every link in it stays under here. */
export const TRY = "/try";

export interface DemoShellApi {
  notify: (text: string, options?: NotifyOptions) => void;
  /** Starts sign-up. A question typed in the demo that it can't answer goes along to the new workspace. */
  signUp: (question?: string) => void;
  /** They reached for work of their own: says what an account gives them, and offers one. */
  own: (step: FirstStep) => void;
  /** Starts a chat with this question; `file` sends the case PDF along. */
  ask: (question: string, file?: boolean) => void;
}
export const DemoShellContext = createContext<DemoShellApi | null>(null);
export function useDemoShell(): DemoShellApi {
  const api = useContext(DemoShellContext);
  if (!api) throw new Error("useDemoShell must be used inside <DemoShell>");
  return api;
}

/** A product's page: its logo and name, what can be done here, then the work. */
export function ModulePage({ product, title, count, actions, children }: { product: Product; title: string; count?: number; actions?: ReactNode; children: ReactNode }) {
  const day = useDayOfMonth();
  return (
    <div className="flex min-h-full flex-col">
      <div className="flex min-h-16 flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 md:px-6">
        <ProductLogo product={product} size={26} day={day} />
        <h1 className="text-xl font-semibold tracking-headline">{title}</h1>
        {count !== undefined ? <span className="text-md text-muted tabular-nums">{count}</span> : null}
        {actions ? <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      {children}
    </div>
  );
}

/** Small tabs that narrow a list, under a page's title. */
export function ViewTabs<T extends string>({ value, onChange, tabs, label }: { value: T; onChange: (v: T) => void; tabs: { value: T; label: string; count?: number }[]; label: string }) {
  return (
    <div role="group" aria-label={label} className="scroll-quiet flex gap-6 overflow-x-auto border-b border-line px-4 md:px-6">
      {tabs.map((t) => (
        <button
          key={t.value}
          type="button"
          aria-pressed={value === t.value}
          onClick={() => onChange(t.value)}
          className={clsx(
            "-mb-px inline-flex h-9 shrink-0 items-center gap-1.5 border-b-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-cta",
            value === t.value ? "border-cta text-ink" : "border-transparent text-muted hover:text-ink",
          )}
        >
          {t.label}
          {t.count !== undefined ? <span className="text-xs text-muted tabular-nums">{t.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

export function SearchField({ value, onChange, label, className }: { value: string; onChange: (v: string) => void; label: string; className?: string }) {
  return <Input type="search" aria-label={label} placeholder={label} value={value} onChange={(e) => onChange(e.target.value)} leading={<Search />} className={clsx("w-full sm:w-72", className)} />;
}

export function SortHead<K extends string>({ k, sort, onSort, children }: { k: K; sort: { key: K; up: boolean }; onSort: (s: { key: K; up: boolean }) => void; children: ReactNode }) {
  const on = sort.key === k;
  return (
    <button type="button" onClick={() => onSort({ key: k, up: on ? !sort.up : true })} className={clsx("inline-flex items-center gap-1 rounded-xs hover:text-ink [&_svg]:size-3", on && "text-ink")}>
      {children}
      {on ? sort.up ? <ArrowUp aria-label="sorted ascending" /> : <ArrowDown aria-label="sorted descending" /> : null}
    </button>
  );
}

export const textLink = "rounded-xs underline-offset-[3px] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cta";
/** A link inside a line of text, told apart by more than its colour. */
export const lineLink = `${textLink} underline decoration-current/40`;

/** A titled block of a record page, with its one action beside the title. */
export function Block({ title, count, action, children, className }: { title: string; count?: number; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section aria-label={title} className={className}>
      <div className="flex min-h-9 items-center gap-2">
        <h2 className="text-md font-semibold">{title}</h2>
        {count !== undefined ? <span className="text-sm text-muted tabular-nums">{count}</span> : null}
        {action ? <div className="ml-auto">{action}</div> : null}
      </div>
      {children}
    </section>
  );
}

/** One line of a list on a record page: a logo or mark, a title, what it is, and a fact on the right. */
export function RowLink({ href, mark, title, detail, end }: { href: string; mark?: ReactNode; title: ReactNode; detail?: ReactNode; end?: ReactNode }) {
  return (
    <li className="border-b border-line last:border-b-0">
      <Link href={href} className="-mx-2 flex min-h-13 items-center gap-3 rounded-md px-2 py-2 transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-cta">
        {mark}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{title}</span>
          {detail ? <span className="block truncate text-sm text-muted">{detail}</span> : null}
        </span>
        {end ? <span className="shrink-0 text-sm text-muted">{end}</span> : null}
      </Link>
    </li>
  );
}

export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 py-2">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="text-sm break-words text-ink">{children}</dd>
    </div>
  );
}

export function NothingHere({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <EmptyState title={title} action={action}>
      {children}
    </EmptyState>
  );
}

export function Missing({ what, href, back }: { what: string; href: string; back: string }) {
  return (
    <>
      <h1 className="sr-only">Not found</h1>
      <EmptyState title={`This ${what} isn’t in the sample`} action={<Link href={href} className="text-sm font-medium text-cta-ink hover:underline">{back}</Link>}>
        It may have been deleted, or the sample was started over.
      </EmptyState>
    </>
  );
}

export const DoneMark = () => <CircleCheck aria-hidden className="size-4 text-ok-mark" />;

/** The trail above a record: its product, then its name. */
export function Crumbs({ items }: { items: { href?: string; label: string }[] }) {
  return (
    <nav aria-label="Breadcrumb" className="px-4 pt-4 md:px-6">
      <ol className="flex flex-wrap items-center gap-1.5 text-sm text-muted">
        {items.map((x, i) => (
          <li key={i} className="flex min-w-0 items-center gap-1.5">
            {i > 0 ? <span aria-hidden>/</span> : null}
            {x.href ? (
              <Link href={x.href} className={clsx(textLink, "hover:text-ink")}>
                {x.label}
              </Link>
            ) : (
              <span aria-current="page" className="truncate text-ink-2">
                {x.label}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
