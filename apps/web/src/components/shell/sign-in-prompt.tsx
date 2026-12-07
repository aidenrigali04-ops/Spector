"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import type { NavFeatures } from "./nav";
import { PageBody } from "./page-body";
import { PageFrame } from "./page-frame";

/** "Sign in to use Clients." */
export const signInToUse = (area: string) => `Sign in to use ${area}.`;

/**
 * A firm area for a visitor (owner, 2026-12-06: the dashboard is free; firm areas need an account): in the
 * normal frame, one line and the ways in. The same for every address in the area, so an id reveals nothing.
 */
export function SignInPrompt({ area, nav }: { area: string; nav?: NavFeatures }) {
  return (
    <PageFrame title={area} nav={nav}>
      <PageBody className="items-start">
        <p className="text-body">{signInToUse(area)}</p>
        <SignInActions />
      </PageBody>
    </PageFrame>
  );
}

/** The ways in: Sign in (the page's primary action) and Create account. */
export function SignInActions() {
  return (
    <div className="flex flex-wrap gap-2">
      <Button asChild size="lg" className="px-4 text-small">
        <Link href="/sign-in">Sign in</Link>
      </Button>
      <Button asChild variant="outline" size="lg" className="px-4 text-small">
        <Link href="/sign-up">Create account</Link>
      </Button>
    </div>
  );
}
