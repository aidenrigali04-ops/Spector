import type { ReactNode } from "react";
import { SpectorWordmark } from "@/components/brand/logos";

/** Onboarding's top line: the wordmark, and a way to sign out (to start again with another email). */
export function OnboardingTop({ signOut }: { signOut: ReactNode }) {
  return (
    <header className="flex items-center justify-between">
      <SpectorWordmark size={26} />
      {signOut}
    </header>
  );
}
