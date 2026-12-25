"use client";

import { clsx } from "clsx";
import { ChevronDown, Menu as MenuIcon, X } from "lucide-react";
import Link from "next/link";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { SpectorMark } from "@/components/brand/logos";
import { SITE_LINKS, START_TRIAL } from "./links";
import { ChatFeature, MENUS, ProfileFeature, type Menu, type MenuItem } from "./site-nav-menus";

/**
 * The site's top bar: Solution, Use cases, Directory, Pricing and Resources in the middle, sign-in and the free trial on
 * the right. Over the hero it's white on the sky; once the page scrolls, it settles on paper with a hairline. A menu opens
 * on hover or click into a panel below the bar, and closes on Escape, a click outside, or leaving it. On a phone the
 * menus fold into one sheet.
 */
export function SiteHeader({ overHero = true }: { overHero?: boolean }) {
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
              src="/brand/spector-logo-white-112.png"
              alt=""
              width={28}
              height={28}
              className={clsx("absolute inset-0 transition-opacity duration-[var(--dur)]", light ? "opacity-100" : "opacity-0")}
            />
            <SpectorMark size={28} className={clsx("absolute inset-0 transition-opacity duration-[var(--dur)]", light ? "opacity-0" : "opacity-100")} />
          </span>
          Spector
        </Link>

        <div ref={navRef} className="hidden lg:block" onPointerLeave={closeSoon} onPointerEnter={cancelClose}>
          <nav aria-label="Site">
            <ul className="flex items-center gap-1">
              {MENUS.map((m) => (
                <Fragment key={m.id}>
                  {m.id === "resources" ? (
                    <li onPointerEnter={() => setOpenMenu(null)}>
                      <Link href={SITE_LINKS.pricing} className={clsx("flex h-9 items-center rounded-md px-3 text-[14px] font-medium transition-colors", linkTone)}>
                        Pricing
                      </Link>
                    </li>
                  ) : null}
                  <MenuTrigger menu={m} open={openMenu === m.id} tone={linkTone} light={light} onOpen={setOpenMenu} onNavigate={() => setOpenMenu(null)} />
                </Fragment>
              ))}
            </ul>
          </nav>
        </div>

        <div className="hidden items-center justify-end gap-2 lg:flex">
          <Link href={SITE_LINKS.signIn} className={clsx("flex h-9 items-center rounded-md px-3 text-[14px] font-medium transition-colors", light ? "text-white hover:bg-white/12" : "text-ink hover:bg-surface")}>
            Sign in
          </Link>
          <Link
            href={SITE_LINKS.startFree}
            className={clsx(
              "inline-flex h-9 shrink-0 items-center rounded-md px-4 text-[14px] font-medium whitespace-nowrap transition-colors",
              light ? "bg-white text-ink shadow-[0_1px_2px_rgb(0_0_0/0.12)] hover:bg-white/90" : "bg-cta text-cta-fg shadow-button-primary hover:bg-cta-hover",
            )}
          >
            {START_TRIAL}
          </Link>
        </div>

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

      {sheet ? <MobileSheet onNavigate={() => setSheet(false)} /> : null}
    </header>
  );
}

function MenuTrigger({
  menu,
  open,
  tone,
  light,
  onOpen,
  onNavigate,
}: {
  menu: Menu;
  open: boolean;
  tone: string;
  light: boolean;
  onOpen: (id: Menu["id"] | null) => void;
  onNavigate: () => void;
}) {
  return (
    <li className="relative" onPointerEnter={(e) => e.pointerType === "mouse" && onOpen(menu.id)}>
      <button
        id={`site-menu-trigger-${menu.id}`}
        type="button"
        aria-expanded={open}
        aria-controls={`site-menu-${menu.id}`}
        onClick={() => onOpen(open ? null : menu.id)}
        className={clsx(
          "flex h-9 items-center gap-1 rounded-md px-3 text-[14px] font-medium transition-colors",
          tone,
          open && (light ? "bg-white/14 text-white" : "bg-surface text-ink"),
        )}
      >
        {menu.label}
        <ChevronDown aria-hidden="true" className={clsx("size-3.5 opacity-70 transition-transform duration-200", open && "rotate-180")} />
      </button>
      <MenuPanel menu={menu} open={open} onNavigate={onNavigate} />
    </li>
  );
}

function MenuPanel({ menu, open, onNavigate }: { menu: Menu; open: boolean; onNavigate: () => void }) {
  const columns = menu.groups.length + (menu.feature ? 1 : 0);
  return (
    <div
      id={`site-menu-${menu.id}`}
      hidden={!open}
      className={clsx("site-menu-panel absolute top-full pt-3", menu.id === "solution" ? "-left-40" : "left-1/2 -translate-x-1/2")}
    >
      <div
        className={clsx(
          "grid max-w-[calc(100vw-48px)] gap-2 rounded-2xl border border-[rgb(14_20_34/0.08)] bg-paper p-3 text-left text-ink",
          "shadow-[0_2px_6px_rgb(10_20_50/0.06),0_32px_72px_-24px_rgb(20_44_120/0.34)]",
          menu.width,
        )}
        style={{ gridTemplateColumns: menu.feature ? `repeat(${columns - 1}, minmax(0, 1fr)) ${menu.feature === "profile" ? "288px" : "minmax(0, 0.95fr)"}` : `repeat(${columns}, minmax(0, 1fr))` }}
      >
        {menu.groups.map((g) => (
          <div key={g.label} className="p-2">
            <p className="px-2.5 pb-2 text-[12.5px] font-medium text-muted">{g.label}</p>
            <ul className="flex flex-col gap-0.5">
              {g.items.map((item) => (
                <li key={item.title}>
                  <PanelLink item={item} onNavigate={onNavigate} />
                </li>
              ))}
            </ul>
          </div>
        ))}
        {menu.feature ? (
          <div className="p-1">{menu.feature === "chat" ? <ChatFeature onNavigate={onNavigate} /> : <ProfileFeature onNavigate={onNavigate} />}</div>
        ) : null}
      </div>
    </div>
  );
}

function PanelLink({ item, onNavigate }: { item: MenuItem; onNavigate: () => void }) {
  return (
    <Link href={item.href} onClick={onNavigate} className="group/item flex items-center gap-3.5 rounded-xl px-2.5 py-2 transition-colors hover:bg-surface focus-visible:bg-surface">
      {item.logo ? (
        <span className="grid size-10 shrink-0 place-items-center rounded-[10px] bg-paper shadow-[0_1px_2px_rgb(10_20_50/0.06)] ring-1 ring-line transition-shadow group-hover/item:ring-line-strong">
          {item.logo}
        </span>
      ) : null}
      <span className="min-w-0">
        <span className="block text-[14.5px] font-medium tracking-[-0.005em] text-ink">{item.title}</span>
        {item.body ? <span className="mt-0.5 block text-[13px] leading-[1.35] text-muted">{item.body}</span> : null}
      </span>
    </Link>
  );
}

function MobileSheet({ onNavigate }: { onNavigate: () => void }) {
  return (
    <nav id="site-sheet" aria-label="Site" className="max-h-[calc(100dvh-64px)] overflow-y-auto border-t border-line bg-paper px-5 pt-2 pb-6 text-ink lg:hidden">
      {MENUS.map((m) => (
        <details key={m.id} className="group border-b border-line">
          <summary className="flex cursor-pointer list-none items-center justify-between py-4 text-[17px] font-medium [&::-webkit-details-marker]:hidden">
            {m.label}
            <ChevronDown aria-hidden="true" className="size-4 text-muted transition-transform group-open:rotate-180" />
          </summary>
          <div className="flex flex-col gap-4 pb-4">
            {m.groups.map((g) => (
              <div key={g.label}>
                <p className="px-1 pb-1 text-[12.5px] font-medium text-muted">{g.label}</p>
                {g.items.map((item) => (
                  <PanelLink key={item.title} item={item} onNavigate={onNavigate} />
                ))}
              </div>
            ))}
          </div>
        </details>
      ))}
      <Link href={SITE_LINKS.pricing} onClick={onNavigate} className="block border-b border-line py-4 text-[17px] font-medium">
        Pricing
      </Link>
      <div className="mt-5 grid gap-2">
        <Link href={SITE_LINKS.startFree} onClick={onNavigate} className="grid h-12 place-items-center rounded-md bg-cta text-[15px] font-medium text-cta-fg">
          {START_TRIAL}
        </Link>
        <Link href={SITE_LINKS.signIn} onClick={onNavigate} className="grid h-12 place-items-center rounded-md border border-line-strong text-[15px] font-medium text-ink">
          Sign in
        </Link>
      </div>
    </nav>
  );
}
