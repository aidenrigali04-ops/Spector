"use client";

import { useContext, useEffect } from "react";
import { ShellContext } from "@/components/shell/shell-context";
import { FIRST_QUESTION_KEY } from "./links";

/** The longest question carried over: the landing page's box takes no more. */
const MAX = 4000;

/**
 * The question someone typed on the landing page before signing up (S2): kept in this tab's sessionStorage (never in
 * the address), it waits in Home's composer after onboarding. Used once, then removed, so it never comes back.
 */
export function FirstQuestion() {
  const startChat = useContext(ShellContext)?.startChat;
  useEffect(() => {
    if (!startChat) return;
    let text = "";
    try {
      text = sessionStorage.getItem(FIRST_QUESTION_KEY)?.trim() ?? "";
      sessionStorage.removeItem(FIRST_QUESTION_KEY);
    } catch {
      return;
    }
    if (text) startChat(text.slice(0, MAX));
  }, [startChat]);
  return null;
}
