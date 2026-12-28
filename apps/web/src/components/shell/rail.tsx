"use client";

import { ThemeMenuItem } from "@/components/settings/theme-menu-item";
import { START_TRIAL } from "@/components/site/links";
import { clsx } from "clsx";
import {
  Check,
  ChevronsUpDown,
  CircleQuestionMark,
  AudioLines,
  Calendar,
  FileSignature,
  FileText,
  FolderClosed,
  Keyboard,
  LayoutTemplate,
  LogIn,
  LogOut,
  Mail,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Receipt,
  Search,
  Settings,
  ShieldCheck,
  SquarePen,
  Table2,
  UserPlus,
  Users,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { DropdownMenu } from "radix-ui";
import { Suspense, useLayoutEffect, useRef, useState } from "react";
import { useDayOfMonth } from "@/lib/use-day-of-month";
import { SpectorMark, type Product } from "@/components/brand/logos";
import { MODULES } from "@/lib/modules";
import { useWaiting, waitingText } from "../messages/waiting";
import {
  Avatar,
  IconButton,
  Kbd,
  Monogram,
  Skeleton,
  Tip,
  floating,
  menuItem,
  menuLabel,
  menuSeparator,
} from "../ui";
import { useViewerOrNull } from "../viewer";
import { helpHref } from "./help-link";
import { SETTINGS_HOME } from "./nav";
import { NotificationsRow } from "./notifications";
import { ArchivedChats, RailRecent } from "./rail-recent";
import { RAIL_ROW } from "./rail-row";
import { useShell } from "./shell-context";
import { HOME_PATH } from "@/lib/site-routing";

const row = RAIL_ROW;

/**
 * The rail sits on the desk, beside the paper. 244px open, 52px collapsed (remembered), a drawer
 * on phones. Each product is listed by its logo, so the collapsed rail reads like a dock.
 *
 * The current page is a soft filled pill under its row that glides from row to row. The glide
 * is one transform, so it stays smooth, and reduced motion turns it off.
 */
export function Rail({
  collapsed,
  onToggle,
  drawerOpen,
  onDrawerClose,
}: {
  collapsed: boolean;
  onToggle: () => void;
  drawerOpen: boolean;
  onDrawerClose: () => void;
}) {
  const { startChat, openPalette } = useShell();
  const narrow = collapsed && !drawerOpen;

  return (
    <>
      {drawerOpen ? (
        <div
          aria-hidden
          className="fixed inset-0 z-[var(--z-drawer)] bg-[rgb(14_20_34/0.24)] animate-fade md:hidden"
          onClick={onDrawerClose}
        />
      ) : null}
      <nav
        aria-label="Main"
        className={clsx(
          "flex shrink-0 flex-col bg-desk",
          drawerOpen
            ? "fixed inset-y-0 left-0 z-[var(--z-drawer)] w-[var(--rail-w)] shadow-modal md:static md:shadow-none"
            : "hidden md:flex",
          narrow ? "md:w-[var(--rail-w-collapsed)]" : "md:w-[var(--rail-w)]",
        )}
      >
        <div
          className={clsx(
            "flex h-[52px] shrink-0 items-center",
            narrow ? "justify-center" : "justify-between pr-1.5 pl-3.5",
          )}
        >
          {narrow ? null : (
            <Link href={HOME_PATH} className="flex items-center gap-2 rounded-md" aria-label="Spector home">
              <SpectorMark size={22} />
              <span className="text-[15px] font-semibold tracking-[-0.02em] text-ink">Spector</span>
            </Link>
          )}
          <IconButton
            label={drawerOpen ? "Close menu" : narrow ? "Open sidebar" : "Close sidebar"}
            side="right"
            size="sm"
            onClick={drawerOpen ? onDrawerClose : onToggle}
            aria-expanded={!narrow}
          >
            {narrow ? <PanelLeftOpen /> : <PanelLeftClose />}
          </IconButton>
        </div>

        <div className={clsx("flex flex-col gap-px", narrow ? "items-center px-2" : "px-2")}>
          <Suspense fallback={<RowSkeleton narrow={narrow} />}>
            <FirmSwitcher narrow={narrow} />
          </Suspense>
          <RailAction
            narrow={narrow}
            label="New chat"
            Icon={SquarePen}
            shortcut="⌘⇧O"
            onClick={() => startChat()}
          />
          <RailAction
            narrow={narrow}
            label="Search"
            Icon={Search}
            shortcut="⌘K"
            onClick={openPalette}
          />
          <NotificationsRow narrow={narrow} />
        </div>

        <div className="scroll-quiet mt-4 min-h-0 flex-1 overflow-y-auto pb-3">
          {/* The same list, unmarked, until the address is known: no shift when the mark arrives. */}
          <Suspense fallback={<RailList narrow={narrow} pathname={null} />}>
            <RailNav narrow={narrow} />
          </Suspense>
        </div>

        <div className={clsx("shrink-0 p-2", narrow && "flex justify-center")}>
          <Suspense fallback={<RowSkeleton narrow={narrow} tall />}>
            <UserMenu narrow={narrow} />
          </Suspense>
        </div>
      </nav>
    </>
  );
}

/** The modules and chats with the current page marked. The address is read here, and only here. */
function RailNav({ narrow }: { narrow: boolean }) {
  return <RailList narrow={narrow} pathname={usePathname()} />;
}

function RailList({ narrow, pathname }: { narrow: boolean; pathname: string | null }) {
  const listRef = useRef<HTMLDivElement>(null);
  const messages = useWaiting();
  const [key, setKey] = useState<{ top: number; height: number; ready: boolean } | null>(null);

  useLayoutEffect(() => {
    const active = listRef.current?.querySelector<HTMLElement>("[aria-current='page']");
    if (!active) {
      setKey(null);
      return;
    }
    // Glide only once the key has a place to glide from; the first placement is instant.
    setKey((k) => ({ top: active.offsetTop, height: active.offsetHeight, ready: k !== null }));
  }, [pathname, narrow]);

  const at = (href: string) =>
    pathname !== null && (pathname === href || pathname.startsWith(`${href}/`));

  return (
    <div
      ref={listRef}
      className={clsx("relative flex flex-col gap-px", narrow ? "items-center px-2" : "px-2")}
    >
      {key ? (
        <span
          aria-hidden
          className={clsx(
            "pointer-events-none absolute top-0 rounded-[8px] bg-nav-hover",
            narrow ? "left-[calc(50%-16px)] w-8" : "inset-x-2",
            key.ready && "transition-[transform,height] duration-200 ease-out motion-reduce:transition-none",
          )}
          style={{ transform: `translateY(${key.top}px)`, height: key.height }}
        />
      ) : null}

      {MODULES.map(({ slug, label, product, attention, alsoAt = [] }) => (
        <RailLink
          key={slug}
          href={`/${slug}`}
          label={label}
          product={product}
          narrow={narrow}
          active={at(`/${slug}`) || alsoAt.some(at)}
          dot={attention}
          count={slug === "messages" ? messages : 0}
        />
      ))}

      {narrow ? null : <RailChats pathname={pathname} />}
      <div className="pt-4">
        <RailLink
          href="/coverage"
          label="What Spector checks"
          Icon={ShieldCheck}
          narrow={narrow}
          active={at("/coverage")}
        />
      </div>
    </div>
  );
}

/** Chats and checks: History (where it is kept) and the latest few. */
function RailChats({ pathname }: { pathname: string | null }) {
  const { nav } = useShell();
  return (
    <>
      <h2 className="px-2 pt-6 pb-1.5 text-xs font-medium text-muted">Chats and checks</h2>
      {nav.history ? (
        <RailLink href="/checks" label="History" narrow={false} active={pathname === "/checks"} />
      ) : null}
      <Suspense fallback={null}>
        <RailRecent pathname={pathname} />
      </Suspense>
      <ArchivedChats pathname={pathname} />
    </>
  );
}

/*
 * A product's sign in the rail (owner, 2026-12-27): a fine grey line, and on the page you are on, the same sign in
 * white on a small circle of the landing page's sky (.rail-sky in globals.css), the one spot of colour in the rail.
 * Both sit in one 22px place, so a row doesn't move when it becomes the current one. Calendar keeps today's date.
 */
const SIGN: Readonly<Record<Product, LucideIcon>> = {
  clients: Users,
  matters: FolderClosed,
  docs: FileText,
  agreements: FileSignature,
  invoices: Receipt,
  calendar: Calendar,
  meetings: AudioLines,
  messages: MessageSquare,
  mail: Mail,
  verify: ShieldCheck,
  agents: Workflow,
  tables: Table2,
  templates: LayoutTemplate,
};

function RailSign({ product, active, day }: { product: Product; active: boolean; day: number | null }) {
  const Sign = SIGN[product];
  return (
    <span
      aria-hidden
      className={clsx(
        "relative -mx-[3px] flex size-[22px] shrink-0 items-center justify-center rounded-full transition-colors duration-150 ease-out motion-reduce:transition-none",
        active ? "rail-sky text-white" : "text-icon group-hover/row:text-ink",
      )}
    >
      <Sign className={active ? "size-3.5" : "size-4"} strokeWidth={active ? 2 : undefined} />
      {product === "calendar" && day !== null ? (
        <span className={clsx("absolute top-[9px] font-semibold tabular-nums", active ? "text-[6px] leading-[6px]" : "text-[7px] leading-[7px]")}>{day}</span>
      ) : null}
    </span>
  );
}

function RailLink({
  href,
  label,
  product,
  Icon,
  narrow,
  active,
  dot,
  count = 0,
}: {
  href: string;
  label: string;
  product?: Product;
  Icon?: LucideIcon;
  narrow: boolean;
  active: boolean;
  dot?: boolean;
  /** How much in it waits for the reader. */
  count?: number;
}) {
  // The Calendar logo shows today's date (the reader's own), never a sample one.
  const today = useDayOfMonth();
  const link = (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={clsx(
        row,
        narrow && "w-8 justify-center px-0",
        // The sheet behind provides the fill; the row only changes its ink.
        active && "font-medium text-ink hover:bg-transparent",
      )}
    >
      {product ? (
        <RailSign product={product} active={active} day={today} />
      ) : Icon ? (
        <Icon aria-hidden />
      ) : null}
      {narrow ? (
        <span className="sr-only">{label}</span>
      ) : (
        <span className="min-w-0 flex-1 truncate">{label}</span>
      )}
      {dot ? (
        <span
          aria-label="Needs you"
          className={clsx(
            "size-1.5 shrink-0 rounded-full bg-cta",
            narrow && "absolute top-1 right-1",
          )}
        />
      ) : null}
      {count ? (
        <span
          className={clsx(
            "shrink-0 rounded-full bg-cta text-center font-semibold text-cta-fg",
            narrow
              ? "absolute -top-0.5 -right-1 min-w-4 px-1 text-[10px] leading-4 ring-2 ring-desk"
              : "min-w-5 px-1.5 text-xs",
          )}
        >
          <span className="sr-only">, </span>
          {waitingText(count)}
          <span className="sr-only"> waiting for you</span>
        </span>
      ) : null}
    </Link>
  );
  return narrow ? (
    <Tip label={label} side="right">
      {link}
    </Tip>
  ) : (
    link
  );
}

function RailAction({
  label,
  Icon,
  shortcut,
  onClick,
  narrow,
}: {
  label: string;
  Icon: LucideIcon;
  shortcut: string;
  onClick: () => void;
  narrow: boolean;
}) {
  const button = (
    <button
      type="button"
      onClick={onClick}
      className={clsx(row, narrow && "w-8 justify-center px-0")}
    >
      <Icon aria-hidden />
      {narrow ? (
        <span className="sr-only">{label}</span>
      ) : (
        <>
          <span className="flex-1">{label}</span>
          <Kbd className="opacity-0 transition-opacity group-hover/row:opacity-100 group-focus-visible/row:opacity-100">
            {shortcut}
          </Kbd>
        </>
      )}
    </button>
  );
  return narrow ? (
    <Tip label={label} shortcut={shortcut} side="right">
      {button}
    </Tip>
  ) : (
    button
  );
}

/** Holds a menu's place while the signed-in person loads, so the rail doesn't jump. */
function RowSkeleton({ narrow, tall }: { narrow: boolean; tall?: boolean }) {
  return (
    <div
      aria-hidden
      className={clsx("flex items-center gap-2.5 p-1.5", tall ? "h-11" : "mb-1 h-8")}
    >
      <Skeleton className={clsx("shrink-0", tall ? "size-7 rounded-full" : "size-5")} />
      {narrow ? null : <Skeleton className="h-3.5 flex-1" />}
    </div>
  );
}

function FirmSwitcher({ narrow }: { narrow: boolean }) {
  const { notify } = useShell();
  const viewer = useViewerOrNull();
  if (!viewer) return null;
  const { firm, otherWorkspaces } = viewer;
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        aria-label={`Workspace: ${firm.name}`}
        className={clsx(
          row,
          "mb-1 data-[state=open]:bg-nav-hover",
          narrow && "w-8 justify-center px-0",
        )}
      >
        <Monogram name={firm.name} className="border-line-ink" />
        {narrow ? null : (
          <>
            <span className="min-w-0 flex-1 truncate font-medium text-ink">{firm.name}</span>
            <ChevronsUpDown aria-hidden className="size-3.5! text-icon" />
          </>
        )}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          side="bottom"
          align="start"
          sideOffset={4}
          className={clsx(floating, "w-60")}
        >
          <DropdownMenu.Label className={menuLabel}>Workspaces</DropdownMenu.Label>
          <DropdownMenu.Item className={menuItem}>
            <Monogram name={firm.name} />
            <span className="flex-1">{firm.name}</span>
            <Check aria-label="Current" className="size-4 text-cta!" />
          </DropdownMenu.Item>
          {otherWorkspaces.map((w) => (
            <DropdownMenu.Item
              key={w.id}
              className={menuItem}
              onSelect={() => notify("Switching workspaces arrives with accounts.")}
            >
              <Monogram name={w.name} />
              <span className="flex-1">{w.name}</span>
            </DropdownMenu.Item>
          ))}
          <DropdownMenu.Separator className={menuSeparator} />
          <DropdownMenu.Item className={menuItem} asChild>
            <Link href="/settings/members">
              <UserPlus aria-hidden />
              Invite people
            </Link>
          </DropdownMenu.Item>
          <DropdownMenu.Item className={menuItem} asChild>
            <Link href={SETTINGS_HOME}>
              <Settings aria-hidden />
              Firm settings
            </Link>
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/** A visitor's way in: Sign in, and the free trial where sign-up is open. */
function SignInRows({ narrow }: { narrow: boolean }) {
  const { nav } = useShell();
  return (
    <div className={clsx("flex flex-col gap-px", narrow && "items-center")}>
      <RailLink href="/sign-in" label="Sign in" Icon={LogIn} narrow={narrow} active={false} />
      {nav.signUp ? (
        <RailLink
          href="/sign-up"
          label={START_TRIAL}
          Icon={UserPlus}
          narrow={narrow}
          active={false}
        />
      ) : null}
    </div>
  );
}

/** In a tab of its own, so the work stays where it is. */
function HelpItem() {
  return (
    <DropdownMenu.Item className={menuItem} asChild>
      <a href={helpHref(usePathname())} target="_blank" rel="noopener">
        <CircleQuestionMark aria-hidden />
        Help
      </a>
    </DropdownMenu.Item>
  );
}

function UserMenu({ narrow }: { narrow: boolean }) {
  const { openPalette, openShortcuts, signOut } = useShell();
  const me = useViewerOrNull();
  if (!me) return <SignInRows narrow={narrow} />;
  const subtitle = me.title ?? me.roleLabel;
  const left = me.trialDaysLeft ?? null;
  return (
    <>
    {left !== null && !narrow ? <p className="px-1.5 pb-1.5 text-xs text-muted">{`Free trial: ${left} ${left === 1 ? "day" : "days"} left`}</p> : null}
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        aria-label={`Account: ${me.name}, ${subtitle}`}
        className={clsx(
          "flex w-full items-center gap-2.5 rounded-md p-1.5 text-left transition-colors duration-[var(--dur-fast)] hover:bg-nav-hover data-[state=open]:bg-nav-hover",
          narrow && "w-auto",
        )}
      >
        <Avatar name={me.name} />
        {narrow ? null : (
          <span className="flex min-w-0 flex-col leading-tight">
            <span className="truncate text-sm font-medium text-ink">{me.name}</span>{" "}
            <span className="truncate text-xs text-muted">{subtitle}</span>
          </span>
        )}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          side="top"
          align="start"
          sideOffset={6}
          className={clsx(floating, "w-60")}
        >
          <DropdownMenu.Label className="px-2 pt-1.5 pb-2">
            <span className="block text-sm font-medium text-ink">{me.name}</span>
            <span className="block truncate text-xs text-muted">{me.email}</span>
          </DropdownMenu.Label>
          <DropdownMenu.Separator className={menuSeparator} />
          <DropdownMenu.Item className={menuItem} asChild>
            <Link href={SETTINGS_HOME}>
              <Settings aria-hidden />
              Settings
            </Link>
          </DropdownMenu.Item>
          <HelpItem />
          <DropdownMenu.Item className={menuItem} onSelect={openPalette}>
            <Search aria-hidden />
            <span className="flex-1">Search and commands</span>
            <Kbd>⌘K</Kbd>
          </DropdownMenu.Item>
          <DropdownMenu.Item className={menuItem} onSelect={openShortcuts}>
            <Keyboard aria-hidden />
            <span className="flex-1">Keyboard shortcuts</span>
            <Kbd>?</Kbd>
          </DropdownMenu.Item>
          <ThemeMenuItem />
          <DropdownMenu.Separator className={menuSeparator} />
          <DropdownMenu.Item className={menuItem} onSelect={() => signOut(me.id)}>
            <LogOut aria-hidden />
            Sign out
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
    </>
  );
}
