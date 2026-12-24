"use client";

import Link from "next/link";
import { START_TRIAL } from "@/components/site/links";
import { Button } from "@/components/ui";
import type { NavFeatures } from "./nav";
import { ACCESS_COPY } from "./account-copy";
import { useSignUp } from "./member";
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
        <p className="text-base">{signInToUse(area)}</p>
        <SignInActions />
      </PageBody>
    </PageFrame>
  );
}

/**
 * The ways in: Sign in (the page's primary action) and, where sign-up is open, the free trial. With real
 * sign-in there is no open sign-up, so the line under Sign in says how to get access instead.
 */
export function SignInActions() {
  const signUp = useSignUp();
  return (
    <div className="flex flex-col items-start gap-3">
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" asChild size="lg" className="px-4 text-sm">
          <Link href="/sign-in">Sign in</Link>
        </Button>
        {signUp ? (
          <Button asChild variant="secondary" size="lg" className="px-4 text-sm">
            <Link href="/sign-up">{START_TRIAL}</Link>
          </Button>
        ) : null}
      </div>
      {signUp ? null : <p className="text-sm text-muted">{ACCESS_COPY}</p>}
    </div>
  );
}
