"use client";

import type { FirmRole } from "@spector/db";
import { ChevronsUpDown, LogOut } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useContext, useTransition, type ReactNode } from "react";
import { signOut } from "@/app/sign-in/actions";
import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from "@/components/ui/menu";
import { FOCUS_RING } from "@/components/ui/scope";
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

const MemberContext = createContext<MemberSummary | null>(null);

/** Puts the signed-in person in reach of the sidebar. The page sets it from `requireMember()`. */
export function MemberProvider({ member, children }: { member: MemberSummary | null; children: ReactNode }) {
  return <MemberContext.Provider value={member}>{children}</MemberContext.Provider>;
}

/** The signed-in person, or null. */
export function useMember(): MemberSummary | null {
  return useContext(MemberContext);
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
 * The sidebar's foot: one account row (initials, name, role) that opens a menu upward with the firm's
 * name, the foot links (`items`: Settings, What Spector checks) and Sign out. Collapsed, the row is the
 * initials alone and opens the same menu. Nothing when signed out: the sidebar then shows the foot links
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
            collapsed ? "size-11 justify-center pointer-fine:size-9" : "min-h-12 w-full px-2 py-1.5",
            FOCUS_RING,
            "focus-visible:outline-offset-[-2px]",
          )}
        >
          <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-caption font-semibold text-primary-foreground">
            {initials(member.name)}
          </span>
          {collapsed ? null : (
            <>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-small font-medium">{member.name}</span>
                <span className="truncate text-caption text-muted-foreground">{role}</span>
              </span>
              <ChevronsUpDown aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            </>
          )}
        </MenuTrigger>
        <MenuContent side="top" align="start" sideOffset={8} collisionPadding={8} className="w-(--radix-dropdown-menu-trigger-width) min-w-60">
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
