import { Suspense, type ReactNode } from "react";
import { signUpOpen } from "@/lib/sign-up";
import { navFeatures } from "@/lib/checks-server";
import { currentMember, foundationOn, type Member } from "@/lib/member";
import { MemberProvider, type MemberSummary } from "./member";
import { SignInPrompt } from "./sign-in-prompt";

type Env = Record<string, string | undefined>;

/*
 * Who may open a framed page with the local firm database on (owner, 2026-12-06): the dashboard is free,
 * firm areas need an account.
 * - Open pages (`/dashboard`, the shown screens and placeholders, checks, not-found): `withMember` / `WithMember`.
 *   A visitor sees the page; a member sees it with their account in the sidebar's foot.
 * - Firm areas (clients, matters, chats): `membersOnly` / `SignedIn`. A visitor sees the sign-in prompt
 *   in the frame, decided before the page renders, so the page makes no database read and an id reveals
 *   nothing.
 * With the firm database off, both leave the page as it is. Request-time with it on: inside Suspense.
 */

const summary = ({ name, role, firmName }: Member): MemberSummary => ({ name, role, firmName });

/** An open page's content, with the member (or null for a visitor) in reach of the sidebar. */
export function withMember(content: ReactNode, env: Env = process.env): ReactNode {
  if (!foundationOn(env)) return content;
  return (
    <Suspense fallback={null}>
      <WithMember env={env}>{content}</WithMember>
    </Suspense>
  );
}

export async function WithMember({
  env = process.env,
  children,
}: {
  env?: Env;
  children: ReactNode;
}) {
  if (!foundationOn(env)) return <>{children}</>;
  const member = await currentMember();
  return (
    <MemberProvider member={member ? summary(member) : null} signUp={signUpOn(env)}>
      {children}
    </MemberProvider>
  );
}

/** A firm area's content, for members only; `area` names it in the prompt ("Sign in to use Clients."). */
export function membersOnly(content: ReactNode, area: string, env: Env = process.env): ReactNode {
  if (!foundationOn(env)) return content;
  return (
    <Suspense fallback={null}>
      <SignedIn env={env} area={area}>
        {content}
      </SignedIn>
    </Suspense>
  );
}

export async function SignedIn({
  env = process.env,
  area,
  children,
}: {
  env?: Env;
  area: string;
  children: ReactNode;
}) {
  if (!foundationOn(env)) return <>{children}</>;
  const member = await currentMember();
  if (!member) return <VisitorPrompt area={area} env={env} />;
  return (
    <MemberProvider member={summary(member)} signUp={signUpOn(env)}>
      {children}
    </MemberProvider>
  );
}

/**
 * "Create account" is offered wherever sign-up is open (S2): local testing always; real sign-in once the owner opens
 * it (`signUpOpen`). Until then /sign-up is not found there, and the line under Sign in says how to get access.
 */
export function signUpOn(env: Env): boolean {
  return signUpOpen(env);
}

/** A firm area's sign-in prompt for a visitor, in the frame, with the ways in this deployment has. */
export function VisitorPrompt({ area, env = process.env }: { area: string; env?: Env }) {
  return (
    <MemberProvider member={null} signUp={signUpOn(env)}>
      <SignInPrompt area={area} nav={navFeatures(env)} />
    </MemberProvider>
  );
}
