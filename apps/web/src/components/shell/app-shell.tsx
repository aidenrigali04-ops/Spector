import { connection } from "next/server";
import { Suspense } from "react";
import { checkStoreAllowed, navFeatures } from "@/lib/checks-server";
import { getViewerOrNull } from "@/server/viewer";
import { Notifier } from "../messages/notifier";
import { WaitingMessages } from "../messages/waiting-messages";
import { ViewerProvider } from "../viewer";
import { Shell } from "./shell";
import { signUpOn } from "./signed-in";

/** The person, read at request time only: the session lives in cookies, never in a prerender. */
async function viewerAtRequest() {
  await connection();
  return getViewerOrNull();
}

/**
 * The shell's frame for any page (the app's layout and the not-found page): the person, or null for a
 * visitor, and what this deployment allows (chat, checks, history, accounts), read from settings alone.
 */
export function AppShell({ children }: { children: React.ReactNode }) {
  const env = process.env;
  return (
    <ViewerProvider viewer={viewerAtRequest()}>
      <Shell
        nav={{ ...navFeatures(env), visitorHistory: checkStoreAllowed(env), signUp: signUpOn(env) }}
      >
        {children}
      </Shell>
      <Suspense fallback={null}>
        <WaitingMessages />
        <Notifier />
      </Suspense>
    </ViewerProvider>
  );
}
