"use client";

import { adNotes, firmAdNotes, type AdField, type AdNote, type FirmAdNote, type FirmPage, type MemberProfile } from "@spector/core";
import { useEffect, useMemo, useState } from "react";
import { scrollWithin } from "@/lib/scroll-within";

/*
 * S7: what the states' advertising rules say about the words a lawyer is typing, under the field they're in. A note
 * quotes the words, says why in a sentence and offers others when there are some. The lawyer decides: only a
 * certificate with nobody named holds a page back. A firm's own page gets the same notes, and nothing holds it back.
 */

/** How long the typing rests before the words are read, so half a sentence isn't. */
const PAUSE = 600;

/** The words a note could be about, as they stand now. */
function textAt(p: MemberProfile, n: AdNote): string {
  if (n.field === "headline") return p.headline;
  if (n.field === "bio") return p.bio;
  const e = n.entry === undefined ? undefined : p.experience[n.entry];
  return e ? [e.title, e.detail].filter(Boolean).join("\n") : "";
}

/** What was typed, once the typing rests. */
function useSettled<T>(typed: T): T {
  const [settled, setSettled] = useState(typed);
  useEffect(() => {
    const t = window.setTimeout(() => setSettled(typed), PAUSE);
    return () => window.clearTimeout(t);
  }, [typed]);
  return settled;
}

/** The notes on a profile while it's typed. A new one waits for a pause; one whose words are gone leaves at once. */
export function useAdNotes(profile: MemberProfile, states: readonly string[]): AdNote[] {
  const settled = useSettled(profile);
  const notes = useMemo(() => adNotes(settled, states), [settled, states]);
  return notes.filter((n) => !n.words || textAt(profile, n).includes(n.words));
}

/** The same for a firm's page. */
export function useFirmAdNotes(page: FirmPage, states: readonly string[]): FirmAdNote[] {
  const settled = useSettled(page);
  const notes = useMemo(() => firmAdNotes(settled, states), [settled, states]);
  return notes.filter((n) => !n.words || page[n.field].includes(n.words));
}

const ACTION = "cursor-pointer font-medium text-cta-ink underline decoration-cta-line underline-offset-4 hover:decoration-current";

/** The notes for one field. It's always there, empty or not, so a screen reader hears a note arrive. */
export function AdNotes({
  notes,
  onText,
  onCertify,
}: {
  notes: readonly Pick<AdNote, "id" | "words" | "says" | "fix">[];
  /** Takes the field's text with the suggested words in it. */
  onText?: (text: string) => void;
  /** Opens the place to say who certified them. */
  onCertify?: () => void;
}) {
  return (
    <div aria-live="polite" className="empty:hidden">
      {notes.length > 0 ? (
        <ul className="flex flex-col gap-2 border-l-2 border-warn-mark py-0.5 pl-3 text-[13px] leading-5 text-ink-2">
          {notes.map((n) => (
            <li key={n.id}>
              {n.words ? <span className="font-medium text-ink">“{n.words}” </span> : null}
              {n.says}
              {n.fix && onText ? (
                <>
                  {" "}
                  <button type="button" className={ACTION} onClick={() => onText(n.fix!.text)}>
                    {n.fix.label}
                  </button>
                </>
              ) : null}
              {n.id === "certified" && onCertify ? (
                <>
                  {" "}
                  <button type="button" className={ACTION} onClick={onCertify}>
                    Say who certified you
                  </button>
                </>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

const PLACES: Record<Exclude<AdField, "experience">, string[]> = {
  headline: ['[data-ad="headline"] input'],
  bio: ['[data-ad="bio"] textarea'],
  certifications: ['[data-ad="certifications"] input', '[data-ad="certifications"] button'],
  fees: ['[data-ad="fees"] button'],
  // The first thing still missing: the address, then the town, then the phone.
  contact: ['[data-ad="contact"] input[value=""]', '[data-ad="contact"] input'],
};

/** Goes to what a note is about, with the cursor in it. */
export function goToNote(n: Pick<AdNote, "field" | "entry">) {
  goTo(...(n.field === "experience" ? [`[data-experience="${n.entry ?? 0}"] textarea`] : PLACES[n.field]));
}

/**
 * Puts the cursor in the first of these that's there, in the middle of the pane it's in. It may only just have
 * appeared. In onboarding the page itself scrolls, and focus alone brings the field into view.
 */
export function goTo(...selectors: string[]) {
  window.requestAnimationFrame(() => {
    const el = selectors.reduce<HTMLElement | null>((found, s) => found ?? document.querySelector<HTMLElement>(s), null);
    el?.focus();
    scrollWithin(el, { block: "center" });
  });
}

/** Whether this note was read and kept when a copy went out: the same words in the same place. */
export function wasKept(n: AdNote, kept: readonly Pick<AdNote, "id" | "field" | "words" | "entry">[]): boolean {
  return kept.some((k) => k.id === n.id && k.field === n.field && k.entry === n.entry && k.words === n.words?.slice(0, 200));
}

/** Where a note's words are, in the middle of a sentence. */
export function placeOf(n: Pick<AdNote, "field" | "entry">): string {
  if (n.field === "experience") return `your experience${n.entry ? `, entry ${n.entry + 1}` : ""}`;
  return { headline: "your headline", bio: "About", certifications: "your certifications", fees: "how you charge", contact: "your office" }[n.field];
}
