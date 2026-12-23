import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { currentMember, localSignInAllowed, signedIn } from "@/lib/member";
import { memberPath, onboardingPath, signUpIntent, signUpOpen, type SignUpIntent } from "@/lib/sign-up";
import { supabaseAuthOn } from "@/lib/supabase-auth";
import { LocalSignUpForm } from "./local-sign-up-form";
import { SignUpForm } from "./sign-up-form";
import { AuthCard } from "../sign-in/screens";
import { signUpHeading } from "./sign-up-copy";

/**
 * /sign-up's content (S2). With real sign-in, once the owner has opened sign-up (`signUpOpen`): the emailed-code form.
 * On this computer's development server: the local form. Anywhere else, not found. Someone already in a firm goes to
 * the app; someone signed in with no firm yet goes on to onboarding.
 */
export async function SignUpGate({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> } = {}) {
  await connection();
  const env = process.env;
  const intent = signUpIntent((await searchParams)?.intent);
  if (supabaseAuthOn(env)) {
    if (!signUpOpen(env)) notFound();
    const state = await signedIn(env);
    if (state.kind === "member") redirect(memberPath(intent));
    if (state.kind === "no-firm") redirect(onboardingPath(intent));
    return <SignUpScreen intent={intent} local={false} />;
  }
  if (!signUpOpen(env) || !localSignInAllowed(env, (await headers()).get("host"))) notFound();
  if (await currentMember()) redirect(memberPath(intent));
  return <SignUpScreen intent={intent} local />;
}

export function SignUpScreen({ intent, local }: { intent: SignUpIntent; local: boolean }) {
  const { title, lead } = signUpHeading(intent);
  return (
    <AuthCard title={title} lead={lead}>
      {local ? <LocalSignUpForm intent={intent} /> : <SignUpForm intent={intent} />}
    </AuthCard>
  );
}
