import { listSeedMembers, type MemberRow } from "@spector/db";
import { headers } from "next/headers";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { ReactNode } from "react";
import { InertButton, InertInput, PreviewBanner } from "@/components/modules/shared";
import { ACCESS_COPY } from "@/components/shell/account-copy";
import { Card } from "@/components/ui/card";
import { localDbFromEnv } from "@/lib/local-db";
import { localSignInAllowed, signedIn } from "@/lib/member";
import { supabaseAuthOn } from "@/lib/supabase-auth";
import { signOut } from "./actions";
import { EmailCodeForm } from "./email-code-form";
import { LINK_FAILED_COPY } from "./sign-in-copy";
import { SignInList } from "./sign-in-list";

/*
 * Sign in and Create account: a centred card on the plain page (no sidebar). The email and password forms
 * show the planned layout only (real accounts arrive with the later database phase): inert, read-only, no
 * <form>, no field names, so nothing typed is kept or sent. The working path is "Sign in as" under Local
 * testing. Both screens are not found wherever local sign-in isn't allowed (production, another host).
 */

/**
 * /sign-in's content. With the hosted database, real sign-in: the email-code form; a member goes to the app; a
 * signed-in person with no firm sees only the note to ask their firm's owner. Otherwise not found unless local
 * sign-in is allowed here.
 */
export async function SignInGate({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> } = {}) {
  const env = process.env;
  if (supabaseAuthOn(env)) {
    const state = await signedIn(env);
    if (state.kind === "member") redirect("/");
    if (state.kind === "no-firm") return <NoFirmScreen />;
    return <RealSignInScreen linkFailed={(await searchParams)?.link === "failed"} />;
  }
  if (!localSignInAllowed(env, (await headers()).get("host"))) notFound();
  const db = await localDbFromEnv(env);
  if (!db) notFound();
  return <SignInScreen members={await listSeedMembers(db)} />;
}

/** /sign-up's content: local only (there is no open sign-up with real sign-in). */
export async function SignUpGate() {
  if (!localSignInAllowed(process.env, (await headers()).get("host"))) notFound();
  return <SignUpScreen />;
}

/** The plain page both screens sit on. */
export function AuthPage({ children }: { children: ReactNode }) {
  return <main className="flex min-h-dvh items-center justify-center px-4 py-12">{children}</main>;
}

function AuthCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card className="w-full max-w-md gap-6 p-6">
      <h1 className="text-title font-medium">{title}</h1>
      {children}
    </Card>
  );
}

function Field({ id, label, type = "text" }: { id: string; label: string; type?: "text" | "email" | "password" }) {
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-small font-medium">
        {label}
      </label>
      <InertInput id={id} type={type} autoComplete="off" />
    </div>
  );
}

/** The planned form: the Preview banner above it, then its fields and one inert button. */
function PreviewForm({ label, submit, children }: { label: string; submit: string; children: ReactNode }) {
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

const LINK = "font-medium text-foreground underline underline-offset-4 hover:text-primary";

export function SignInScreen({ members }: { members: MemberRow[] }) {
  return (
    <AuthCard title="Sign in">
      <PreviewForm label="Sign in with email" submit="Sign in">
        <Field id="sign-in-email" label="Email" type="email" />
        <Field id="sign-in-password" label="Password" type="password" />
      </PreviewForm>
      <p className="text-small text-muted-foreground">
        {"New to Spector? "}
        <Link href="/sign-up" className={LINK}>
          Create account
        </Link>
      </p>
      <section aria-labelledby="local-testing" className="flex flex-col gap-4 border-t border-border pt-6">
        <h2 id="local-testing" className="text-body font-medium">
          Local testing
        </h2>
        <SignInList members={members} />
      </section>
    </AuthCard>
  );
}

/** Real sign-in: an emailed code or link. Accounts are made by the firm's owner or an admin, never here. */
export function RealSignInScreen({ linkFailed = false }: { linkFailed?: boolean }) {
  return (
    <AuthCard title="Sign in to Spector">
      {linkFailed ? (
        <p role="alert" className="rounded-control border border-border bg-muted px-3 py-2 text-small">
          {LINK_FAILED_COPY}
        </p>
      ) : null}
      <EmailCodeForm />
      <div className="flex flex-col gap-2 border-t border-border pt-4 text-small text-muted-foreground">
        <p>{ACCESS_COPY}</p>
        <Link href="/" className={LINK}>
          Back to Spector
        </Link>
      </div>
    </AuthCard>
  );
}

/** Signed in, but in no firm: what to do, and a way to sign out (to try another email). Nothing else. */
export function NoFirmScreen() {
  return (
    <AuthCard title="Ask your firm's owner to add you">
      <p className="text-small text-muted-foreground">
        You&apos;re signed in, but this email isn&apos;t part of a firm on Spector yet. Ask your firm&apos;s owner or an admin to
        add it, then sign in again. Used a different email at work? Sign out and use that one.
      </p>
      <form action={signOut}>
        <button type="submit" className={LINK}>
          Sign out
        </button>
      </form>
    </AuthCard>
  );
}

export function SignUpScreen() {
  return (
    <AuthCard title="Create account">
      <PreviewForm label="Create an account" submit="Create account">
        <Field id="sign-up-name" label="Name" />
        <Field id="sign-up-email" label="Work email" type="email" />
        <Field id="sign-up-password" label="Password" type="password" />
        <Field id="sign-up-firm" label="Firm name" />
      </PreviewForm>
      <p className="text-small text-muted-foreground">
        {"Already have an account? "}
        <Link href="/sign-in" className={LINK}>
          Sign in
        </Link>
      </p>
    </AuthCard>
  );
}
