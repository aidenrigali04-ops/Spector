"use client";

import { CloudOff } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { useShell } from "@/components/shell/shell-context";
import { Button } from "@/components/ui";
import { useViewerOrNull } from "@/components/viewer";
import { useOutbox } from "./outbox";

/* Messages without a connection: what it says, and staying on the page. */

const STAYS = "You’re offline. That opens once you’re back.";

/**
 * Opens another page of Spector. A page that can't be fetched would take this one away for the browser's own error
 * page, so offline it says so and stays.
 */
export function useGo(): (href: string) => void {
  const router = useRouter();
  const { notify } = useShell();
  return useCallback((href) => (navigator.onLine ? router.push(href) : notify(STAYS)), [router, notify]);
}

/** Until there may be a connection again: the browser says so, or a while has passed. */
const aWhile = (ms: number) =>
  new Promise<void>((resolve) => {
    const over = () => {
      clearTimeout(timer);
      window.removeEventListener("online", over);
      resolve();
    };
    const timer = setTimeout(over, ms);
    window.addEventListener("online", over);
  });

/** Whether it's the router that asks, for a page to show and not for one that may be opened later. */
const forPage = (init?: RequestInit): boolean => {
  const headers = new Headers(init?.headers);
  return headers.has("rsc") && !headers.has("next-router-prefetch");
};

/**
 * Next goes to a page it couldn't fetch as a browser does, and without a connection that's the end of this page, with
 * what's typed on it. The browser is asked first wherever it can be, but the connection may go while a page is on its
 * way, as after each message that's read. So until the returned function is called, a page asked for in vain is asked
 * for again once there's a connection. `tell` says whether one waits.
 *
 * Next has this as `experimental.useOffline`. That sends every server action again too, all over Spector, and what
 * makes something would have to be safe to send twice first.
 */
export function holdPages(tell: (waits: boolean) => void): () => void {
  const ask = window.fetch;
  let waiting = 0;
  const held: typeof fetch = async (input, init) => {
    if (!forPage(init)) return ask(input, init);
    for (let tries = 0; ; tries++) {
      try {
        const answer = await ask(input, init);
        if (tries > 1) tell(--waiting > 0);
        return answer;
      } catch (e) {
        if (init?.signal?.aborted) throw e;
        // The second time it's no blip.
        if (tries === 1) tell(++waiting > 0);
        await aWhile(Math.min(500 * 2 ** tries, 4_000));
      }
    }
  };
  window.fetch = held;
  return () => {
    if (window.fetch === held) window.fetch = ask;
  };
}

/** Over every page of Messages: says while nothing can go out, and what happens to what's written meanwhile. */
export function Connection() {
  const me = useViewerOrNull()?.id;
  return me ? <Band me={me} /> : null;
}

function Band({ me }: { me: string }) {
  const { unsent, stopped: nothingSent, outbox } = useOutbox(me);
  const { notify } = useShell();
  // The browser may believe in a connection that isn't there: a page that was asked for says so too.
  const [pageWaits, setPageWaits] = useState(false);
  useEffect(() => holdPages(setPageWaits), []);
  const stopped = nothingSent ?? (pageWaits ? "unreachable" : null);
  // As useGo does, for every link on the page. It comes before the link's own handler, which leaves a click that's
  // been dealt with alone.
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (navigator.onLine || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!link || link.target || link.hasAttribute("download") || link.origin !== location.origin) return;
      if (link.hash && link.pathname === location.pathname && link.search === location.search) return;
      e.preventDefault();
      notify(STAYS);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [notify]);

  const n = unsent.filter((u) => !u.error).length;
  const go = n === 0 ? "Messages you write go" : n === 1 ? "1 message goes" : `${n} messages go`;
  return (
    <div role="status">
      {stopped ? (
        <div className="flex min-h-9 items-center gap-2 border-b border-warn-line bg-warn-soft px-5 py-1.5 text-sm text-ink">
          <CloudOff aria-hidden className="size-4 shrink-0 text-warn-mark" />
          <p className="min-w-0 flex-1">
            {stopped === "offline" ? `You’re offline. ${go} out when you’re back.` : stopped === "unreachable" ? `Can’t reach Spector. ${go} out once it answers.` : `You’re signed out. ${go} out once you sign in.`}
          </p>
          {stopped === "unreachable" ? (
            <Button variant="link" size="sm" onClick={outbox.now}>
              Try now
            </Button>
          ) : stopped === "signed-out" ? (
            <Button asChild variant="link" size="sm">
              <a href="/sign-in">Sign in</a>
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
