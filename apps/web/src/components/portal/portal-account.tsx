"use client";

import { useEffect } from "react";
import { signOut } from "@/app/(paper)/(portal)/portal/[address]/actions";

/** Who's signed in, in the firm's bar, and the way out. */
export function PortalAccount({ address, who }: { address: string; /** Their name, or their email address. */ who: string }) {
  return (
    <div className="flex min-w-0 shrink items-center gap-2 text-[15px]">
      <span className="truncate max-sm:sr-only">{who}</span>
      <form action={signOut.bind(null, address)} className="shrink-0">
        <button type="submit" className="-mr-2 min-h-11 rounded-md px-2 font-semibold underline-offset-[3px] outline-offset-[-2px] outline-current hover:underline focus-visible:outline-2">
          Sign out
        </button>
      </form>
    </div>
  );
}

/** Shown again from the browser's own copy (Back, after signing or signing out), a page is read afresh. */
export function useFreshOnReturn(): void {
  useEffect(() => {
    const back = (e: PageTransitionEvent) => {
      if (e.persisted) window.location.reload();
    };
    window.addEventListener("pageshow", back);
    return () => window.removeEventListener("pageshow", back);
  }, []);
}
