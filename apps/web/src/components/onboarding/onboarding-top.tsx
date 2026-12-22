import type { ReactNode } from "react";
import { SpectorWordmark } from "@/components/brand/logos";

/** Onboarding's top line: the wordmark, and a way to sign out (to start again with another email). */
export function OnboardingTop({ signOut }: { signOut: ReactNode }) {
  return (
    <header className="mx-auto flex h-16 w-full max-w-[40rem] items-center justify-between px-5">
      <SpectorWordmark size={22} />
      {signOut}
    </header>
  );
}
