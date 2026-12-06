"use client";

import type { FirmRole } from "@spector/db";
import { LogOut } from "lucide-react";
import { createContext, useContext, type ReactNode } from "react";
import { signOut } from "@/app/sign-in/actions";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/cn";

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

/** The sidebar's foot: name, "<Role> · <Firm>" and Sign out. Collapsed, a Sign out icon button. Nothing when signed out. */
export function MemberBlock({ collapsed = false, className }: { collapsed?: boolean; className?: string }) {
  const member = useContext(MemberContext);
  if (!member) return null;
  const caption = `${ROLE_LABELS[member.role]} · ${member.firmName}`;

  if (collapsed) {
    return (
      <form action={signOut} className={cn("mt-auto flex justify-center px-3 pb-3", className)}>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button type="submit" variant="ghost" size="icon" aria-label="Sign out" className="text-muted-foreground">
              <LogOut aria-hidden />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="right">Sign out · {member.name}</TooltipContent>
        </Tooltip>
      </form>
    );
  }

  return (
    <div className={cn("mt-auto flex items-center gap-2 border-t border-border px-4 py-3", className)}>
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-small font-medium">{member.name}</span>
        <span className="truncate text-caption text-muted-foreground">{caption}</span>
      </div>
      <form action={signOut}>
        <Button type="submit" variant="ghost" size="lg" className="px-3 text-small">
          Sign out
        </Button>
      </form>
    </div>
  );
}
