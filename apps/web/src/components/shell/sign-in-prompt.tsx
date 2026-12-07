"use client";

import Link from "next/link";
import { Button } from "@/components/ui-classic/button";
import type { NavFeatures } from "./nav";
import { ACCESS_COPY } from "./account-copy";
import { useSignUp } from "./member-block";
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

/**
 * The ways in: Sign in (the page's primary action) and, with local testing's sign-in, Create account. With real
 * sign-in there is no open sign-up, so the line under Sign in says how to get access instead.
 */
export function SignInActions() {
  const signUp = useSignUp();
  return (
    <div className="flex flex-col items-start gap-3">
      <div className="flex flex-wrap gap-2">
        <Button asChild size="lg" className="px-4 text-small">
          <Link href="/sign-in">Sign in</Link>
        </Button>
        {signUp ? (
          <Button asChild variant="outline" size="lg" className="px-4 text-small">
            <Link href="/sign-up">Create account</Link>
          </Button>
        ) : null}
      </div>
      {signUp ? null : <p className="text-small text-muted-foreground">{ACCESS_COPY}</p>}
    </div>
  );
}
