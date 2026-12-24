"use client";

import { clsx } from "clsx";
import { useCallback, useRef, useState, type FormEvent, type ReactNode } from "react";
import { siteButton } from "../buttons";
import { limitOf, loadShelves, shelfEnd } from "./books";
import { judge, placeToOpen, type Finding } from "./judge";
import { openVolume } from "./look";
import { pagesFor, type Pages } from "./pages";
import { readBrief } from "./read";
import { SaidText } from "./said";
import { OpenPages, Wall, type Shelved } from "./wall";
import type { Rig } from "./wall-rig";

/** What to say when nothing in the box reads as a citation to a case. */
function unread(text: string): string {
  if (!text.trim()) return "Type a citation first: 410 U.S. 113.";
  if (/§|\bU\.?\s?S\.?\s?C\b|\bC\.?\s?F\.?\s?R\b|\bRule\b/.test(text)) return "That’s a statute or a rule. This checks cases.";
  if (/^\s*\d{1,4}\s+[A-Z][\w. ]*$/.test(text)) return "Add the page: volume, book, then page, like 410 U.S. 113.";
  if (!/\d/.test(text)) return "That’s a name. Add where it’s printed: 410 U.S. 113.";
  return "Type it as volume, book and page, like 410 U.S. 113.";
}

/** Others to try, for someone with no citation at hand: three real ones in three bindings, then a volume that was never printed. */
const TRIES = ["Brown v. Board of Education, 347 U.S. 483 (1954)", "Palsgraf v. Long Island R.R. Co., 248 N.Y. 339 (1928)", "Marbury v. Madison, 5 U.S. 137 (1803)", "Doe v. Acme Airlines, Inc., 1204 F.3d 88 (2d Cir. 2021)"];

/** The volume a citation names, as the wall shelves it, or null when it names no printed book. */
function shelved({ cite }: Finding, now: Date): Shelved | null {
  if (!cite.book) return null;
  const end = shelfEnd(cite.book, now);
  const limit = limitOf(cite.book, now);
  return { abbr: cite.book.abbr, volume: cite.volume, last: end && cite.volume <= (limit || Infinity) ? Math.max(end, cite.volume) : end };
}

/** One citation, checked: the box, the answer in words, and the volume it's in, open at the page. `story` is told of the sample only. */
export function CitesHero({ sample, sampleText, story, children }: { sample: Finding; sampleText: string; story: ReactNode; children: ReactNode }) {
  const [text, setText] = useState(sampleText);
  const [finding, setFinding] = useState(sample);
  const [pages, setPages] = useState<Pages | null>(() => pagesFor(sample));
  const [open, setOpen] = useState(true);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [more, setMore] = useState(false);
  /** Which of the others comes next, or null once someone has typed their own. */
  const [next, setNext] = useState<number | null>(0);
  const rig = useRef<Rig | null>(null);
  const run = useRef(0);
  const [first] = useState<Shelved>(() => ({ abbr: sample.cite.book!.abbr, last: sample.cite.book!.last, volume: sample.cite.volume }));
  const ready = useCallback((made: Rig) => {
    rig.current = made;
  }, []);

  const check = async (typed: string) => {
    const mine = ++run.current;
    setProblem("");
    setBusy(true);
    const now = new Date();
    try {
      const cites = readBrief(typed, await loadShelves());
      if (mine !== run.current) return;
      const cite = cites[0];
      if (!cite) {
        setProblem(unread(typed));
        return;
      }
      setOpen(false);
      const place = placeToOpen(cite);
      // The wall turns while the volume is on its way.
      const before = judge(cite, undefined, now);
      const target = shelved(before, now);
      const turned = target ? rig.current?.go(target.abbr, target.last, target.volume) : undefined;
      const found = place ? judge(cite, await openVolume(place.book, place.volume), now) : before;
      if (mine !== run.current) return;
      setFinding(found);
      setMore(cites.length > 1);
      setBusy(false);
      await turned;
      if (mine !== run.current) return;
      const opened = pagesFor(found);
      setPages(opened);
      setOpen(opened !== null);
    } catch {
      if (mine === run.current) setProblem("That didn’t load. Check your connection and try again.");
    } finally {
      if (mine === run.current) setBusy(false);
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    // On a phone the keyboard covers the answer.
    if (matchMedia("(pointer: coarse)").matches) (document.activeElement as HTMLElement | null)?.blur();
    setNext((n) => (text === sampleText || TRIES.includes(text) ? n : null));
    void check(text);
  };
  const tryNext = () => {
    const typed = TRIES[next ?? 0]!;
    setText(typed);
    setNext(((next ?? 0) + 1) % TRIES.length);
    void check(typed);
  };

  return (
    <>
      <div className="relative z-[5] mx-auto flex max-w-[980px] flex-col items-center px-5 pt-[100px] text-center md:pt-[108px]">
        {children}
        <form onSubmit={submit} className="cites-ask mt-6 w-full max-w-[680px]">
          <label htmlFor="cite" className="sr-only">
            A case citation
          </label>
          <input
            id="cite"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onFocus={(e) => e.target.select()}
            placeholder="410 U.S. 113"
            autoComplete="off"
            autoCapitalize="off"
            enterKeyHint="go"
            spellCheck={false}
            maxLength={600}
            aria-describedby="cite-answer"
            className="min-w-0 flex-1 bg-transparent text-[16px] text-ink outline-none placeholder:text-muted"
          />
          <button type="submit" className={siteButton("primary", "max-sm:w-full")}>
            Check
          </button>
        </form>
        <div id="cite-answer" role="status" className={clsx("cites-answer mt-4 max-w-[780px] text-pretty", busy && "cites-busy")}>
          {problem ? (
            <p className="text-[17px] leading-7 font-medium">{problem}</p>
          ) : (
            <>
              <p className="text-[17px] leading-7 font-medium sm:text-[18px]">
                <SaidText said={finding.said} />
              </p>
              <p className="mt-0.5 text-[15px] leading-6 text-white">
                {finding.notes.map((note, i) => (
                  <span key={i}>
                    <SaidText said={note} />{" "}
                  </span>
                ))}
                {finding === sample ? (
                  story
                ) : finding.link ? (
                  <a href={finding.link.href} target="_blank" rel="noreferrer" className="cites-link">
                    {finding.link.label}
                  </a>
                ) : null}{" "}
                {next === null ? null : (
                  <button type="button" onClick={tryNext} className={clsx("cites-link", finding !== sample && finding.link && "ms-3")}>
                    {finding === sample ? "Try a real one" : "Try another"}
                  </button>
                )}
              </p>
            </>
          )}
        </div>
        {more ? <p className="mt-2 text-[15px] text-white">That’s the first one. For the rest, check the whole brief below.</p> : null}
      </div>
      <Wall first={first} open={open} onReady={ready}>
        {pages ? <OpenPages pages={pages} /> : null}
      </Wall>
    </>
  );
}
