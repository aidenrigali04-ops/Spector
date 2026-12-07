"use client";

import { ChevronRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { ProductLogo } from "@/components/brand/logos";
import { ME, NEEDS_YOU, SAMPLE_TODAY, type ContextRef, type Message } from "@/lib/sample-data";
import { Composer, type ComposerMessage } from "../composer/composer";
import { useShell, type Seed } from "../shell/shell-context";
import { Thread, localExchange } from "./chat-view";

/** A new chat. Starting over (New chat, ⌘⇧O, or a "start in chat" action) remounts it. */
export function HomeView() {
  const { seed } = useShell();
  return <Home key={seed.key} seed={seed} />;
}

function Home({ seed }: { seed: Seed }) {
  const [started, setStarted] = useState<{ messages: Message[]; refs: ContextRef[] } | null>(null);

  const send = (m: ComposerMessage) => {
    setStarted({ messages: localExchange(m), refs: m.refs.filter((r) => r.kind === "client" || r.kind === "matter") });
  };

  if (started) {
    return <Thread key="started" draftKey="home-thread" initial={started.messages} contextRefs={started.refs} />;
  }

  return (
    <div className="scroll-quiet flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="flex w-full flex-1 flex-col items-center justify-center px-4 pt-6 pb-[8vh] md:px-6">
        <p className="text-sm text-muted">
          <time dateTime={SAMPLE_TODAY.toISOString().slice(0, 10)}>
            {SAMPLE_TODAY.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })}
          </time>
        </p>
        <h1 className="mt-1.5 text-center text-2xl font-semibold text-ink">Where should we start, {ME.name.split(" ")[0]}?</h1>
        <div className="mt-7 flex w-full justify-center">
          <Composer
            draftKey="home"
            placement="home"
            // Key 0 is the first visit, which keeps any saved draft; a real seed replaces it.
            seed={seed.key ? seed.text : undefined}
            initialRefs={seed.refs}
            onSubmit={send}
            autoFocus
          />
        </div>
        <NeedsYou />
      </div>
    </div>
  );
}

/** At most three things waiting on the lawyer. More would be a to-do app, not a nudge. */
function NeedsYou() {
  return (
    <section aria-labelledby="needs-you" className="mt-12 w-full max-w-[680px]">
      <h2 id="needs-you" className="flex items-baseline gap-2 px-1 text-sm font-medium text-ink">
        Needs you <span className="text-xs font-normal text-muted tabular-nums">{NEEDS_YOU.length}</span>
      </h2>
      <ul className="mt-2.5 overflow-hidden rounded-lg border border-line bg-paper">
        {NEEDS_YOU.map((n) => (
          <li key={n.id} className="border-line not-first:border-t">
            <Link href={n.href} className="group flex items-center gap-3.5 px-4 py-3 transition-colors duration-[var(--dur-fast)] hover:bg-surface">
              <ProductLogo product={n.product} size={22} day={SAMPLE_TODAY.getDate()} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-ink">{n.title}</span>
                <span className="block truncate text-xs text-muted">{n.meta}</span>
              </span>
              <span className="shrink-0 text-xs text-muted tabular-nums">{n.when}</span>
              <ChevronRight
                aria-hidden
                className="-ml-1 size-4 shrink-0 text-icon opacity-0 transition-[opacity,transform] duration-[var(--dur-fast)] group-hover:translate-x-0.5 group-hover:opacity-100"
              />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
