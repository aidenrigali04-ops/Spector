"use client";

import type { FirmRole } from "@spector/db";
import { createContext, useContext, type ReactNode } from "react";

/** What a page may show of the signed-in person. No ids reach the browser. */
export interface MemberSummary {
  name: string;
  role: FirmRole;
  firmName: string;
}

const MemberContext = createContext<{ member: MemberSummary | null; signUp: boolean }>({
  member: null,
  signUp: false,
});

/**
 * Puts the signed-in person in reach of the page (chat and checks ask whether someone is signed in). The page sets it from `requireMember()`. `signUp` says
 * whether "Create account" may be offered: only with local testing's sign-in, which opts in (`signUpOn(env)`). Off by
 * default, here and with no provider at all: with real sign-in there is no open sign-up (a firm's owner or an admin
 * adds people) and /sign-up is not found, so a page that forgets to say never links to it.
 */
export function MemberProvider({
  member,
  signUp = false,
  children,
}: {
  member: MemberSummary | null;
  signUp?: boolean;
  children: ReactNode;
}) {
  return <MemberContext.Provider value={{ member, signUp }}>{children}</MemberContext.Provider>;
}

/** The signed-in person, or null. */
export function useMember(): MemberSummary | null {
  return useContext(MemberContext).member;
}

/** Whether "Create account" may be offered here (see `MemberProvider`). */
export function useSignUp(): boolean {
  return useContext(MemberContext).signUp;
}
