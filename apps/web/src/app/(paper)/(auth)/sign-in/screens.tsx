import { listLocalSignUps, listSeedMembers, type MemberRow } from "@spector/db";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import type { ReactNode } from "react";
import { AuthSplit } from "@/components/auth/auth-split";
import { ProviderButtons } from "@/components/auth/provider-buttons";
import { InertButton, InertInput, PreviewBanner } from "@/components/modules/shared";
import { ACCESS_COPY } from "@/components/shell/account-copy";
import { KeepsEarly } from "@/components/shell/keeps-early";
import { localDbFromEnv } from "@/lib/local-db";
import { localSignInAllowed, signedIn } from "@/lib/member";
import { memberPath, onboardingPath, signUpIntent, signUpOpen, type SignUpIntent } from "@/lib/sign-up";
import { supabaseAuthOn } from "@/lib/supabase-auth";
import { signUpLink } from "../sign-up/sign-up-copy";
import { signOut } from "./actions";
import { PasswordForm } from "./password-form";
import { SignInForm } from "./sign-in-form";
import { LINK_RETIRED_COPY } from "./sign-in-copy";
import { SignInList } from "./sign-in-list";

/*
 * Sign in and sign up: the form beside a picture (AuthSplit, no rail). The email and password forms
 * show the planned layout only (real accounts arrive with the later database phase): inert, read-only, no
 * <form>, no field names, so nothing typed is kept or sent. The working path is "Sign in as" under Local
 * testing. Not found wherever local sign-in isn't allowed (production, another host). Signing up is sign-up/screens.tsx.
 */

/**
 * /sign-in's content. With the hosted database, real sign-in: email and password, then an emailed code; a member goes
 * to the app; a signed-in person with no firm sees only the note to ask their firm's owner. Otherwise not found unless
 * local sign-in is allowed here.
 */
export async function SignInGate({
  searchParams,
}: { searchParams?: Promise<Record<string, string | string[] | undefined>> } = {}) {
  // Read per request: who is signed in, the host and the local people are never prerendered.
  await connection();
  const env = process.env;
  const query = await searchParams;
  // Someone claiming a page who already has an account signs in here and goes on to their profile (S5).
  const intent = signUpIntent(query?.intent);
  if (supabaseAuthOn(env)) {
    const state = await signedIn(env);
    if (state.kind === "member") redirect(memberPath(intent));
    // Signed in with no firm yet: onboarding makes theirs (S2). While sign-up is closed, only their firm can add them.
    if (state.kind === "no-firm" && signUpOpen(env)) redirect(onboardingPath(intent));
    if (state.kind === "no-firm") return <NoFirmScreen />;
    return <RealSignInScreen linkRetired={query?.link !== undefined} intent={intent} />;
  }
  if (!localSignInAllowed(env, (await headers()).get("host"))) notFound();
  const db = await localDbFromEnv(env);
  if (!db) notFound();
  const [members, others] = await Promise.all([listSeedMembers(db), listLocalSignUps(db)]);
  return <SignInScreen members={members} others={others} intent={intent} />;
}

/** The split screen around every form here: the wordmark and one main region, beside a picture. */
export function AuthPage({ children }: { children: ReactNode }) {
  return (
    <KeepsEarly page>
      <AuthSplit>{children}</AuthSplit>
    </KeepsEarly>
  );
}

/** One form: its heading, then its fields. */
export function AuthCard({ title, lead, children }: { title: string; lead?: string; children: ReactNode }) {
  return (
    <div className="flex w-full flex-col gap-7">
      <div className="flex flex-col gap-2">
        <h1 className="text-[32px] leading-[1.1] font-semibold tracking-[-0.03em] text-balance text-ink">{title}</h1>
        {lead ? <p className="text-base text-ink-2">{lead}</p> : null}
      </div>
      {children}
    </div>
  );
}

function Field({
  id,
  label,
  type = "text",
}: {
  id: string;
  label: string;
  type?: "text" | "email" | "password";
}) {
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <InertInput id={id} type={type} autoComplete="off" />
    </div>
  );
}

/** The planned form: the Preview banner above it, then its fields and one inert button. */
function PreviewForm({
  label,
  submit,
  children,
}: {
  label: string;
  submit: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4">
      <PreviewBanner />
      <fieldset data-preview-form="" aria-label={label} className="flex min-w-0 flex-col gap-4">
        {children}
        <InertButton variant="primary" size="lg">
          {submit}
        </InertButton>
      </fieldset>
    </div>
  );
}

const LINK = "font-medium text-ink underline underline-offset-4 hover:text-cta-ink";

export function SignInScreen({ members, others = [], intent }: { members: MemberRow[]; others?: MemberRow[]; intent?: SignUpIntent }) {
  return (
    <AuthCard title="Sign in">
      <ProviderButtons />
      <PreviewForm label="Sign in with email" submit="Sign in">
        <Field id="sign-in-email" label="Email" type="email" />
        <Field id="sign-in-password" label="Password" type="password" />
      </PreviewForm>
      <p className="text-sm text-muted">
        {"New to Spector? "}
        <SignUpLink intent={intent} />
      </p>
      <section
        aria-labelledby="local-testing"
        className="flex flex-col gap-4 border-t border-line pt-6"
      >
        <h2 id="local-testing" className="text-base font-medium">
          Local testing
        </h2>
        <SignInList members={members} others={others} intent={intent} />
      </section>
    </AuthCard>
  );
}

/**
 * Real sign-in: email and password, then an emailed code. Accounts are made by the firm's owner or an admin, never
 * here. `linkRetired`: arrived from an old emailed sign-in link (/auth/confirm), which no longer signs anyone in.
 */
export function RealSignInScreen({ linkRetired = false, intent }: { linkRetired?: boolean; intent?: SignUpIntent }) {
  return (
    <AuthCard title="Sign in to Spector">
      {linkRetired ? (
        <p role="status" className="rounded-md border border-line bg-surface px-3 py-2 text-sm">
          {LINK_RETIRED_COPY}
        </p>
      ) : null}
      <SignInForm intent={intent} />
      <AccessFoot intent={intent} />
    </AuthCard>
  );
}

/** /sign-in/password's content: with real sign-in only (local testing has no passwords). Request-time, like /sign-in. */
export async function PasswordGate() {
  await connection();
  if (!supabaseAuthOn(process.env)) notFound();
  return <PasswordScreen />;
}

/** Set or reset a password: also how a new member sets their first one. */
export function PasswordScreen() {
  return (
    <AuthCard title="Set or reset your password">
      <PasswordForm />
      <AccessFoot />
    </AuthCard>
  );
}

function SignUpLink({ intent }: { intent?: SignUpIntent }) {
  const { href, label } = signUpLink(intent);
  return (
    <Link href={href} className={LINK}>
      {label}
    </Link>
  );
}

/** Under both real forms: how to get an account, and the way back to the site. */
function AccessFoot({ intent }: { intent?: SignUpIntent }) {
  return (
    <div className="flex flex-col gap-2 border-t border-line pt-4 text-sm text-muted">
      {signUpOpen(process.env) ? (
        <p>
          {"New to Spector? "}
          <SignUpLink intent={intent} />
        </p>
      ) : (
        <p>{ACCESS_COPY}</p>
      )}
      <Link href="/" className={LINK}>
        Back to Spector
      </Link>
    </div>
  );
}

/** Signed in, but in no firm: what to do, and a way to sign out (to try another email). Nothing else. */
export function NoFirmScreen() {
  return (
    <AuthCard title="Ask your firm's owner to add you">
      <p className="text-sm text-muted">
        You&apos;re signed in, but this email isn&apos;t part of a firm on Spector yet. Ask your
        firm&apos;s owner or an admin to add it, then sign in again. Used a different email at work?
        Sign out and use that one.
      </p>
      <form action={signOut}>
        <button type="submit" className={LINK}>
          Sign out
        </button>
      </form>
    </AuthCard>
  );
}
