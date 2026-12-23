"use client";

import { clsx } from "clsx";
import { ChevronDown, Menu as MenuIcon, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { SpectorMark } from "@/components/brand/logos";
import { SITE_LINKS } from "./links";
import { MENUS, PLAIN, type Menu, type MenuItem, type Place, type Side } from "./site-nav-menus";

/**
 * The site's top bar. Lawyers choosing software get Product, Who it's for, Lawyer profiles and Pricing; people looking
 * for a lawyer get the directory and a way over to the lawyers' side, nothing else (site-nav-menus.tsx). `at` marks
 * the page you're on. Over the hero it's white on the sky; once the page scrolls, it settles on paper with a hairline.
 * A menu opens on hover or click and closes on Escape, a click outside, or leaving it. On a phone it's one sheet.
 */
export function SiteHeader({ overHero = true, side = "software", at }: { overHero?: boolean; side?: Side; at?: Place }) {
  const [scrolled, setScrolled] = useState(!overHero);
  const [sheet, setSheet] = useState(false);
  const [openMenu, setOpenMenu] = useState<Menu["id"] | null>(null);
  const closeTimer = useRef<number | null>(null);
  const navRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!overHero) return;
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [overHero]);

  const cancelClose = useCallback(() => {
    if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
    closeTimer.current = null;
  }, []);
  const closeSoon = useCallback(() => {
    cancelClose();
    closeTimer.current = window.setTimeout(() => setOpenMenu(null), 140);
  }, [cancelClose]);

  useEffect(() => {
    if (!openMenu) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const id = openMenu;
      setOpenMenu(null);
      document.getElementById(`site-menu-trigger-${id}`)?.focus();
    };
    const onDown = (e: PointerEvent) => {
      if (!navRef.current?.contains(e.target as Node)) setOpenMenu(null);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [openMenu]);

  const light = !scrolled && !sheet;
  const linkTone = light ? "text-white/90 hover:bg-white/12 hover:text-white" : "text-ink-2 hover:bg-surface hover:text-ink";

  return (
    <header
      className={clsx(
        "fixed inset-x-0 top-0 z-[var(--z-sticky)] transition-[background-color,box-shadow,color] duration-[var(--dur)]",
        light ? "bg-transparent text-white" : "bg-paper/95 text-ink shadow-[0_1px_0_var(--line)] backdrop-blur",
      )}
    >
      <div className="mx-auto grid h-16 max-w-[1240px] grid-cols-[1fr_auto] items-center gap-6 px-5 md:px-8 lg:grid-cols-[1fr_auto_1fr]">
        <Link href="/" className="flex w-fit items-center gap-2 text-[19px] font-semibold tracking-[-0.02em]" aria-label="Spector home">
          {/* Over the sky, the white logo alone; once scrolled, the blue hexagon. Both stay loaded so they cross-fade. */}
          <span className="relative size-7 shrink-0">
            {/* eslint-disable-next-line @next/next/no-img-element -- a fixed-size brand mark; no optimisation needed. */}
            <img
              src="/brand/spector-logo-white.png"
              alt=""
              width={28}
              height={28}
              className={clsx("absolute inset-0 transition-opacity duration-[var(--dur)]", light ? "opacity-100" : "opacity-0")}
            />
            <SpectorMark size={28} className={clsx("absolute inset-0 transition-opacity duration-[var(--dur)]", light ? "opacity-0" : "opacity-100")} />
          </span>
          Spector
        </Link>

        {side === "software" ? (
          <div ref={navRef} className="relative hidden lg:block" onPointerLeave={closeSoon} onPointerEnter={cancelClose}>
            <nav aria-label="Site">
              <ul className="flex items-center gap-1">
                {MENUS.map((m) => (
                  <MenuTrigger key={m.id} menu={m} open={openMenu === m.id} here={m.items.some((i) => i.at === at)} tone={linkTone} light={light} onOpen={setOpenMenu} />
                ))}
                {PLAIN.map((l) => (
                  <li key={l.href} onPointerEnter={() => setOpenMenu(null)}>
                    <BarLink href={l.href} here={l.at !== null && l.at === at} tone={linkTone} light={light}>
                      {l.label}
                    </BarLink>
                  </li>
                ))}
              </ul>
            </nav>
            {MENUS.map((m) => (
              <MenuPanel key={m.id} menu={m} at={at} open={openMenu === m.id} onNavigate={() => setOpenMenu(null)} />
            ))}
          </div>
        ) : (
          <span className="hidden lg:block" />
        )}

        {side === "software" ? (
          <div className="hidden items-center justify-end gap-1 lg:flex">
            <BarLink href={SITE_LINKS.directory} tone={linkTone} light={light}>
              Find a lawyer
            </BarLink>
            <BarLink href={SITE_LINKS.signIn} tone={linkTone} light={light}>
              Sign in
            </BarLink>
            <Link
              href={SITE_LINKS.startFree}
              className={clsx(
                "ml-2 inline-flex h-9 shrink-0 items-center rounded-md px-4 text-[14px] font-medium whitespace-nowrap transition-colors",
                light ? "bg-white text-ink shadow-[0_1px_2px_rgb(0_0_0/0.12)] hover:bg-white/90" : "bg-cta text-cta-fg shadow-button-primary hover:bg-cta-hover",
              )}
            >
              Start free
            </Link>
          </div>
        ) : (
          <nav aria-label="Site" className="hidden items-center justify-end gap-1 lg:flex">
            <BarLink href={SITE_LINKS.directory} here={at === "directory"} tone={linkTone} light={light}>
              Find a lawyer
            </BarLink>
            <BarLink href="/" tone={linkTone} light={light}>
              I&rsquo;m a lawyer
            </BarLink>
          </nav>
        )}

        <button
          type="button"
          className={clsx("ml-auto grid size-10 place-items-center rounded-md lg:hidden", light ? "hover:bg-white/10" : "hover:bg-surface")}
          aria-expanded={sheet}
          aria-controls="site-sheet"
          aria-label={sheet ? "Close menu" : "Open menu"}
          onClick={() => setSheet((o) => !o)}
        >
          {sheet ? <X className="size-5" /> : <MenuIcon className="size-5" />}
        </button>
      </div>

      {sheet ? <MobileSheet side={side} at={at} onNavigate={() => setSheet(false)} /> : null}
    </header>
  );
}

/** A plain link in the bar. The page you're on is marked and announced. */
function BarLink({ href, here = false, tone, light, children }: { href: string; here?: boolean; tone: string; light: boolean; children: ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={here ? "page" : undefined}
      className={clsx("flex h-9 items-center rounded-md px-2.5 text-[14.5px] font-medium whitespace-nowrap transition-colors xl:px-3", here ? (light ? "bg-white/16 text-white" : "bg-surface text-ink") : tone)}
    >
      {children}
    </Link>
  );
}

function MenuTrigger({ menu, open, here, tone, light, onOpen }: { menu: Menu; open: boolean; here: boolean; tone: string; light: boolean; onOpen: (id: Menu["id"] | null) => void }) {
  return (
    <li onPointerEnter={(e) => e.pointerType === "mouse" && onOpen(menu.id)}>
      <button
        id={`site-menu-trigger-${menu.id}`}
        type="button"
        aria-expanded={open}
        aria-controls={`site-menu-${menu.id}`}
        onClick={() => onOpen(open ? null : menu.id)}
        className={clsx("flex h-9 items-center gap-1 rounded-md px-2.5 text-[14.5px] font-medium whitespace-nowrap transition-colors xl:px-3", open || here ? (light ? "bg-white/16 text-white" : "bg-surface text-ink") : tone)}
      >
        {menu.label}
        <ChevronDown aria-hidden="true" className={clsx("size-3.5 opacity-70 transition-transform duration-200", open && "rotate-180")} />
      </button>
    </li>
  );
}

function MenuPanel({ menu, at, open, onNavigate }: { menu: Menu; at?: Place; open: boolean; onNavigate: () => void }) {
  return (
    <div id={`site-menu-${menu.id}`} hidden={!open} className="site-menu-panel absolute top-full left-0 pt-3">
      <div className="overflow-hidden rounded-xl border border-[rgb(14_20_34/0.08)] bg-paper text-left text-ink shadow-[0_2px_6px_rgb(10_20_50/0.06),0_32px_72px_-24px_rgb(20_44_120/0.34)]">
        <ul className={clsx("grid gap-1 p-3", menu.layout)}>
          {menu.items.map((item) => (
            <li key={item.at}>
              <PanelLink item={item} here={item.at === at} onNavigate={onNavigate} />
            </li>
          ))}
        </ul>
        {menu.foot ? (
          <p className="flex items-center justify-between gap-4 border-t border-line bg-surface px-6 py-3.5 text-[14px] text-ink-2">
            {menu.foot.text}
            <Link href={menu.foot.href} onClick={onNavigate} className="font-medium text-cta-ink underline decoration-cta-line underline-offset-4 hover:decoration-current">
              {menu.foot.action}
            </Link>
          </p>
        ) : null}
      </div>
    </div>
  );
}

function PanelLink({ item, here, onNavigate }: { item: MenuItem; here: boolean; onNavigate: () => void }) {
  return (
    <Link href={item.href} onClick={onNavigate} aria-current={here ? "page" : undefined} className={clsx("flex items-center gap-3.5 rounded-lg px-3 py-2.5 transition-colors hover:bg-surface focus-visible:bg-surface", here && "bg-surface")}>
      {item.logo ? <span className="grid size-10 shrink-0 place-items-center rounded-[10px] bg-paper shadow-[0_1px_2px_rgb(10_20_50/0.06)] ring-1 ring-line">{item.logo}</span> : null}
      <span className="min-w-0">
        <span className="block text-[15px] font-medium tracking-[-0.005em] text-ink">{item.title}</span>
        <span className="mt-0.5 block text-[13.5px] leading-[1.35] text-ink-2">{item.body}</span>
      </span>
    </Link>
  );
}

const SHEET_ROW = "block border-b border-line py-4 text-[17px] font-medium";

function MobileSheet({ side, at, onNavigate }: { side: Side; at?: Place; onNavigate: () => void }) {
  const box = "max-h-[calc(100dvh-64px)] overflow-y-auto border-t border-line bg-paper px-5 pt-2 pb-6 text-ink lg:hidden";
  if (side === "clients")
    return (
      <nav id="site-sheet" aria-label="Site" className={box}>
        <Link href={SITE_LINKS.directory} onClick={onNavigate} aria-current={at === "directory" ? "page" : undefined} className={SHEET_ROW}>
          Find a lawyer
        </Link>
        <Link href="/" onClick={onNavigate} className="block py-4 text-[17px] font-medium">
          I&rsquo;m a lawyer
        </Link>
      </nav>
    );
  return (
    <nav id="site-sheet" aria-label="Site" className={box}>
      {MENUS.map((m) => (
        <details key={m.id} className="group border-b border-line">
          <summary className="flex cursor-pointer list-none items-center justify-between py-4 text-[17px] font-medium [&::-webkit-details-marker]:hidden">
            {m.label}
            <ChevronDown aria-hidden="true" className="size-4 text-muted transition-transform group-open:rotate-180" />
          </summary>
          <div className="pb-4">
            {m.items.map((item) => (
              <PanelLink key={item.at} item={item} here={item.at === at} onNavigate={onNavigate} />
            ))}
          </div>
        </details>
      ))}
      {PLAIN.map((l) => (
        <Link key={l.href} href={l.href} onClick={onNavigate} aria-current={l.at !== null && l.at === at ? "page" : undefined} className={SHEET_ROW}>
          {l.label}
        </Link>
      ))}
      <Link href={SITE_LINKS.directory} onClick={onNavigate} className={SHEET_ROW}>
        Find a lawyer
      </Link>
      <div className="mt-5 grid gap-2">
        <Link href={SITE_LINKS.startFree} onClick={onNavigate} className="grid h-12 place-items-center rounded-md bg-cta text-[15px] font-medium text-cta-fg">
          Start free
        </Link>
        <Link href={SITE_LINKS.signIn} onClick={onNavigate} className="grid h-12 place-items-center rounded-md border border-line-strong text-[15px] font-medium text-ink">
          Sign in
        </Link>
      </div>
    </nav>
  );
}
