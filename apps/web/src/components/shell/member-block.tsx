"use client";

import type { FirmRole } from "@spector/db";
import { ChevronDown, LogIn, LogOut } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useContext, useTransition, type ReactNode } from "react";
import { signOut } from "@/app/(classic)/sign-in/actions";
import { Button } from "@/components/ui-classic/button";
import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from "@/components/ui-classic/menu";
import { FOCUS_RING } from "@/components/ui-classic/scope";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui-classic/tooltip";
import { cn } from "@/lib/cn";
import { isCurrent, type NavItem } from "./nav";

/** What the sidebar shows of the signed-in person. No ids reach the browser. */
export interface MemberSummary {
  name: string;
  role: FirmRole;
  firmName: string;
}

// Kept here, not imported from @spector/db, so the browser bundle never pulls in the database package.
const ROLE_LABELS: Record<FirmRole, string> = {
  owner: "Owner",
  admin: "Admin",
  attorney: "Attorney",
  paralegal: "Paralegal",
  staff: "Staff",
};

const MemberContext = createContext<{ member: MemberSummary | null; signUp: boolean }>({ member: null, signUp: false });

/**
 * Puts the signed-in person in reach of the sidebar. The page sets it from `requireMember()`. `signUp` says
 * whether "Create account" may be offered: only with local testing's sign-in, which opts in (`signUpOn(env)`). Off by
 * default, here and with no provider at all: with real sign-in there is no open sign-up (a firm's owner or an admin
 * adds people) and /sign-up is not found, so a page that forgets to say never links to it.
 */
export function MemberProvider({ member, signUp = false, children }: { member: MemberSummary | null; signUp?: boolean; children: ReactNode }) {
  return <MemberContext.Provider value={{ member, signUp }}>{children}</MemberContext.Provider>;
}

/** The signed-in person, or null. */
export function useMember(): MemberSummary | null {
  return useContext(MemberContext).member;
}

/** Whether "Create account" may be offered here (see `MemberProvider`). */
export function useSignUp(): boolean {
  return useContext(MemberContext).signUp;
}

/** "Dana Okafor" → "DO"; one word → its first letter. */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "";
  const first = words[0]![0] ?? "";
  const last = words.length > 1 ? (words[words.length - 1]![0] ?? "") : "";
  return (first + last).toUpperCase();
}

/**
 * The sidebar's foot: one compact account row ("DO  Dana Okafor · Owner ⌄") that opens a menu upward with
 * the firm's name, the foot links (`items`: Settings, What Spector checks) and Sign out. Collapsed, the row
 * is the initials alone and opens the same menu. Nothing when signed out: the sidebar then shows the foot links
 * as plain rows.
 */
export function MemberBlock({
  collapsed = false,
  items = [],
  onNavigate,
  className,
}: {
  collapsed?: boolean;
  items?: NavItem[];
  onNavigate?: () => void;
  className?: string;
}) {
  const member = useMember();
  const pathname = usePathname();
  const [, startTransition] = useTransition();
  if (!member) return null;
  const role = ROLE_LABELS[member.role];

  return (
    <div className={cn("mt-auto shrink-0 border-t border-border p-2", collapsed && "flex justify-center", className)}>
      <Menu>
        <MenuTrigger
          aria-label={collapsed ? `Account: ${member.name}` : undefined}
          className={cn(
            "flex items-center gap-3 rounded-control text-left transition-colors hover:bg-accent data-[state=open]:bg-accent",
            collapsed ? "size-11 justify-center pointer-fine:size-9" : "min-h-11 max-w-full gap-2 px-2 pointer-fine:min-h-9",
            FOCUS_RING,
            "focus-visible:outline-offset-[-2px]",
          )}
        >
          <span aria-hidden className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-caption font-semibold text-primary-foreground">
            {initials(member.name)}
          </span>
          {collapsed ? null : (
            <>
              <span className="min-w-0 truncate text-small">
                <span className="font-medium">{member.name}</span>
                <span className="text-muted-foreground"> · {role}</span>
              </span>
              <ChevronDown aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            </>
          )}
        </MenuTrigger>
        <MenuContent side="top" align="start" sideOffset={8} collisionPadding={8} className="w-60">
          <MenuLabel className="truncate">{member.firmName}</MenuLabel>
          {items.map((item) => {
            const Icon = item.icon;
            return (
              <MenuItem key={item.href} asChild>
                <Link
                  href={item.href}
                  onClick={onNavigate}
                  aria-current={isCurrent(item.href, pathname) ? "page" : undefined}
                  // The page on screen: a tint and medium weight, not colour alone.
                  className="aria-[current=page]:bg-accent aria-[current=page]:font-medium"
                >
                  <Icon aria-hidden className="text-muted-foreground" />
                  {item.label}
                </Link>
              </MenuItem>
            );
          })}
          <MenuSeparator />
          <MenuItem onSelect={() => startTransition(() => signOut())}>
            <LogOut aria-hidden className="text-muted-foreground" />
            Sign out
          </MenuItem>
        </MenuContent>
      </Menu>
    </div>
  );
}

/**
 * The sidebar's foot for a visitor, where the account row sits for a member (owner, 2026-12-06): "Sign in"
 * (outline) and, with local testing's sign-in, "Create account" (quiet) side by side; with real sign-in, Sign in
 * alone across the foot. Collapsed, one sign-in icon button with a tooltip.
 */
export function SignedOutFoot({ collapsed = false, onNavigate }: { collapsed?: boolean; onNavigate?: () => void }) {
  const signUp = useSignUp();
  if (collapsed) {
    return (
      <div data-account-foot="" className="flex shrink-0 justify-center px-2 pb-2">
        <Tooltip>
          <TooltipTrigger asChild>
            <Link
              href="/sign-in"
              onClick={onNavigate}
              aria-label="Sign in"
              className={cn(
                "flex size-11 items-center justify-center rounded-control border border-border bg-card transition-colors hover:bg-accent pointer-fine:size-9",
                FOCUS_RING,
              )}
            >
              <LogIn aria-hidden className="size-4" />
            </Link>
          </TooltipTrigger>
          <TooltipContent side="right">Sign in</TooltipContent>
        </Tooltip>
      </div>
    );
  }
  return (
    <div data-account-foot="" className="flex shrink-0 gap-2 px-3 pb-3">
      <Button asChild variant="outline" size="sm" className="flex-1">
        <Link href="/sign-in" onClick={onNavigate}>
          {signUp ? null : <LogIn aria-hidden />}
          Sign in
        </Link>
      </Button>
      {signUp ? (
        <Button asChild variant="ghost" size="sm" className="flex-1">
          <Link href="/sign-up" onClick={onNavigate}>
            Create account
          </Link>
        </Button>
      ) : null}
    </div>
  );
}
