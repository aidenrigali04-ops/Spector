"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useDeferredValue, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Shell } from "../heading";
import { Clouds } from "../sky";
import type { HelpCard } from "./cards";
import { findHelp } from "./find";
import { HelpView } from "./view";

/** How many answers fit beside the screen. */
const ROOM = 6;

/**
 * A question the visitor finishes, and the product's own screen answering it: whichever answer they're on says what to
 * do in a sentence, and the cloud over the screen opens where they'd press first.
 */
export function HelpLookup({ cards, first }: { cards: HelpCard[]; /** Shown before anything is typed. */ first: string[] }) {
  const router = useRouter();
  const [typed, setTyped] = useState("");
  const asked = useDeferredValue(typed).trim();
  const answers = useCallback((words: string) => (words ? findHelp(cards, words).slice(0, ROOM) : first.flatMap((slug) => cards.find((c) => c.slug === slug) ?? [])), [cards, first]);
  const found = useMemo(() => answers(asked), [answers, asked]);
  const [looked, look] = useState<string | null>(null);
  const on = found.find((c) => c.slug === looked) ?? found[0];
  const list = useRef<HTMLUListElement>(null);
  const box = useRef<HTMLInputElement>(null);

  // Up and down go through the answers and back to the question.
  const step = (e: KeyboardEvent, by: 1 | -1, from: number) => {
    const links = list.current?.querySelectorAll("a");
    if (!links?.length) return;
    e.preventDefault();
    const to = from + by;
    if (to < 0) box.current?.focus();
    else links[Math.min(to, links.length - 1)]!.focus();
  };

  return (
    <section aria-labelledby="page-title" className="help-hero">
      <Clouds name="pricing" className="help-sky" />
      <Shell className="relative">
        <form
          role="search"
          aria-label="Help"
          className="help-ask"
          onSubmit={(e) => {
            e.preventDefault();
            // The list follows the words a moment later. What opens is the answer to the words in the box.
            const words = typed.trim();
            const to = words === asked ? on : answers(words)[0];
            if (to) router.push(`/help/${to.slug}`);
          }}
        >
          <h1 id="page-title">
            How do I<span className="sr-only"> use Spector?</span>
          </h1>
          <label className="help-blank">
            <span className="sr-only">What you’re trying to do</span>
            <input
              ref={box}
              type="search"
              value={typed}
              placeholder="add a client"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              enterKeyHint="go"
              onChange={(e) => {
                setTyped(e.target.value);
                look(null);
              }}
              onKeyDown={(e) => e.key === "ArrowDown" && step(e, 1, -1)}
            />
            <span aria-hidden="true">?</span>
          </label>
        </form>

        <div className="help-panel">
          <div className="help-found">
            {found.length ? (
              <ul ref={list} aria-label={asked ? "Answers" : "Asked most"}>
                {found.map((c, i) => (
                  <li key={c.slug} data-on={c === on ? "" : undefined}>
                    <Link
                      href={`/help/${c.slug}`}
                      onPointerEnter={() => look(c.slug)}
                      onFocus={() => look(c.slug)}
                      onKeyDown={(e) => (e.key === "ArrowDown" ? step(e, 1, i) : e.key === "ArrowUp" ? step(e, -1, i) : undefined)}
                    >
                      <b>{c.ask[0]!.toUpperCase() + c.ask.slice(1)}</b>
                      <span className="help-short">
                        <span>
                          {c.short} <i>See each step</i>
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="help-none">
                <p>
                  <b>Nothing here answers that yet.</b>
                </p>
                <p>
                  Try other words, or <Link href="/contact?about=problem">ask us</Link>. A person writes back.
                </p>
              </div>
            )}
          </div>
          <HelpView shot={on?.shot ?? null} zoom={on?.zoom} alt="" eager className="help-first" />
        </div>
        <p role="status" className="sr-only">
          {asked ? (found.length === 1 ? "1 answer" : `${found.length} answers`) : ""}
        </p>
      </Shell>
      <Clouds name="pricing-front" className="help-bank" />
    </section>
  );
}
