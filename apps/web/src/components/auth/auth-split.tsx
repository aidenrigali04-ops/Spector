import Link from "next/link";
import type { ReactNode } from "react";
import { SpectorWordmark } from "@/components/brand/logos";
import { ContractVisual } from "./contract-visual";

/**
 * Every signing-in screen (S2): the form on the left, the picture on the right, which holds still while a long form
 * scrolls. Below 1024px the form has the screen.
 */
export function AuthSplit({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-dvh bg-paper lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
      <div className="flex min-w-0 flex-col px-5 pt-7 pb-8 sm:px-10">
        <Link href="/" aria-label="Spector home" className="self-start rounded-md">
          <SpectorWordmark size={26} />
        </Link>
        <main className="mx-auto flex w-full max-w-[25rem] flex-1 flex-col justify-center py-12">{children}</main>
        <p className="text-[13px] text-muted">Spector isn&apos;t a law firm and doesn&apos;t give legal advice.</p>
      </div>
      <div data-auth-visual="" className="sticky top-0 h-dvh min-h-[40rem] py-3 pr-3 max-lg:hidden">
        <ContractVisual />
      </div>
    </div>
  );
}
