import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { currentMember, localSignInAllowed, signedIn } from "@/lib/member";
import { memberPath, onboardingPath, signUpIntent, signUpOpen, type SignUpIntent } from "@/lib/sign-up";
import { supabaseAuthOn } from "@/lib/supabase-auth";
import { ClosedSignUp } from "./closed-sign-up";
import { LocalSignUpForm } from "./local-sign-up-form";
import { SignUpForm } from "./sign-up-form";
import { AuthCard, NoFirmScreen } from "../sign-in/screens";
import { signUpClosed, signUpHeading } from "./sign-up-copy";

/**
 * /sign-up's content (S2). With real sign-in: the emailed-code form once the owner has opened sign-up (`signUpOpen`),
 * and until then a page that says so, because every "Start free trial" on the site leads here. On this computer's
 * development server: the local form, or that same page. Anywhere else, not found. Someone already in a firm goes to
 * the app; someone signed in with no firm yet goes on to onboarding, or while sign-up is closed is told who can add them.
 */
export async function SignUpGate({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> } = {}) {
  await connection();
  const env = process.env;
  const intent = signUpIntent((await searchParams)?.intent);
  if (supabaseAuthOn(env)) {
    const state = await signedIn(env);
    if (state.kind === "member") redirect(memberPath(intent));
    if (!signUpOpen(env)) return state.kind === "no-firm" ? <NoFirmScreen /> : <SignUpClosedScreen intent={intent} />;
    if (state.kind === "no-firm") redirect(onboardingPath(intent));
    return <SignUpScreen intent={intent} local={false} />;
  }
  if (!localSignInAllowed(env, (await headers()).get("host"))) notFound();
  if (await currentMember()) redirect(memberPath(intent));
  return signUpOpen(env) ? <SignUpScreen intent={intent} local /> : <SignUpClosedScreen intent={intent} />;
}

export function SignUpClosedScreen({ intent }: { intent: SignUpIntent }) {
  return (
    <AuthCard {...signUpClosed(intent)}>
      <ClosedSignUp intent={intent} />
    </AuthCard>
  );
}

export function SignUpScreen({ intent, local }: { intent: SignUpIntent; local: boolean }) {
  const { title, lead } = signUpHeading(intent);
  return (
    <AuthCard title={title} lead={lead}>
      {local ? <LocalSignUpForm intent={intent} /> : <SignUpForm intent={intent} />}
    </AuthCard>
  );
}
