"use client";

import { useRouter } from "next/navigation";
import { useContext, useEffect } from "react";
import { ShellContext } from "@/components/shell/shell-context";
import { FIRST_QUESTION_KEY, FIRST_STEP_KEY, FIRST_STEPS, FIRST_TEMPLATE_KEY, type FirstStep } from "./links";

/** The longest question carried over: the landing page's box takes no more. */
const MAX = 4000;

/**
 * The question someone typed on the landing page before signing up (S2): kept in this tab's sessionStorage (never in
 * the address), it waits in Home's composer after onboarding. Used once, then removed, so it never comes back.
 * Without one, a visitor who signed up from the demo to add their own client (or file, or team) is taken there.
 * Someone who filled in a legal template to send it goes straight to that instead (S18); the page there takes it out.
 */
export function FirstQuestion() {
  const startChat = useContext(ShellContext)?.startChat;
  const router = useRouter();
  useEffect(() => {
    if (!startChat) return;
    let text = "";
    let step: string | null = null;
    try {
      if (sessionStorage.getItem(FIRST_TEMPLATE_KEY)) {
        router.replace("/agreements/templates/from-library");
        return;
      }
      text = sessionStorage.getItem(FIRST_QUESTION_KEY)?.trim() ?? "";
      sessionStorage.removeItem(FIRST_QUESTION_KEY);
      step = sessionStorage.getItem(FIRST_STEP_KEY);
      sessionStorage.removeItem(FIRST_STEP_KEY);
    } catch {
      return;
    }
    if (text) {
      startChat(text.slice(0, MAX));
      return;
    }
    // Only a page named in the list: what's stored is never used as an address.
    const page = step && Object.hasOwn(FIRST_STEPS, step) ? FIRST_STEPS[step as FirstStep] : null;
    if (page) router.replace(page);
  }, [startChat, router]);
  return null;
}
