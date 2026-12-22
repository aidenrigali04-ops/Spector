import { Card } from "@/components/ui";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { currentMember, localSignInAllowed, signedIn } from "@/lib/member";
import { onboardingPath, signUpOpen } from "@/lib/sign-up";
import { supabaseAuthOn } from "@/lib/supabase-auth";
import type { SignUpIntent } from "../sign-in/real-actions";
import { LocalSignUpForm } from "./local-sign-up-form";
import { SignUpForm } from "./sign-up-form";
import { signUpHeading } from "./sign-up-copy";

/**
 * /sign-up's content (S2). With real sign-in, once the owner has opened sign-up (`signUpOpen`): the emailed-code form.
 * On this computer's development server: the local form. Anywhere else, not found. Someone already in a firm goes to
 * the app; someone signed in with no firm yet goes on to onboarding.
 */
export async function SignUpGate({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> } = {}) {
  await connection();
  const env = process.env;
  const intent: SignUpIntent = (await searchParams)?.intent === "claim" ? "claim" : undefined;
  if (supabaseAuthOn(env)) {
    if (!signUpOpen(env)) notFound();
    const state = await signedIn(env);
    if (state.kind === "member") redirect("/");
    if (state.kind === "no-firm") redirect(onboardingPath(intent));
    return <SignUpScreen intent={intent} local={false} />;
  }
  if (!signUpOpen(env) || !localSignInAllowed(env, (await headers()).get("host"))) notFound();
  if (await currentMember()) redirect("/");
  return <SignUpScreen intent={intent} local />;
}

export function SignUpScreen({ intent, local }: { intent: SignUpIntent; local: boolean }) {
  const { title, lead } = signUpHeading(intent);
  return (
    <Card className="w-full gap-6 p-6 shadow-xs">
      <div className="flex flex-col gap-1.5">
        <h1 className="text-lg font-medium">{title}</h1>
        <p className="text-sm text-muted">{lead}</p>
      </div>
      {local ? <LocalSignUpForm intent={intent} /> : <SignUpForm intent={intent} />}
    </Card>
  );
}
