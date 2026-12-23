"use client";

import { clsx } from "clsx";
import { useRef, useState, type DragEvent, type FormEvent } from "react";
import { flushSync } from "react-dom";
import { siteButton } from "../buttons";
import { H2, LEDE, SECTION_Y, Shell, Soft } from "../heading";
import { loadShelves } from "./books";
import { excerpts, pieces, tally, type Excerpt } from "./excerpt";
import { judge, placeToOpen, plainText, type Finding, type Mark } from "./judge";
import { openVolume } from "./look";
import { pagesFor, type Pages } from "./pages";
import { Pen, type Stroke } from "./pen";
import { readBrief, type Cite } from "./read";
import { SaidText } from "./said";
import { bindingOf } from "./wall-run";
import { readWord } from "./word";

interface Row {
  cite: Cite;
  excerpt: Excerpt;
  /** Null until its volume has come. */
  finding: Finding | null;
}

const rowsOf = (text: string, cites: readonly Cite[], findings: readonly (Finding | null)[]): Row[] => excerpts(text, cites).map((excerpt) => ({ cite: cites[excerpt.of]!, excerpt, finding: findings[excerpt.of] ?? null }));

const MARKS: Record<Mark, { stroke: Stroke; word: string; filter: string }> = {
  wrong: { stroke: "cross", word: "Not there", filter: "Not there" },
  fix: { stroke: "nearly", word: "Needs a correction", filter: "To correct" },
  ask: { stroke: "query", word: "Look it up", filter: "To look up" },
  right: { stroke: "tick", word: "Right", filter: "Right" },
};
const ORDER: Mark[] = ["wrong", "fix", "ask", "right"];
/** A list this long is worth sorting through. */
const LONG = 9;

const PDF = "We can’t open a PDF here. Select its text, copy it and paste it.";
const NOT_WORD = "That isn’t a Word file we can read. Save it as .docx, or paste its text.";

/**
 * The whole brief: paste it or open the Word file, and each citation comes back with what's printed at its page. The
 * brief is read here, in the visitor's browser; only the volumes it names are asked for (look.ts).
 */
export function WholeBrief({ sampleText, sample }: { sampleText: string; sample: Finding[] }) {
  const [rows, setRows] = useState(() => rowsOf(sampleText, sample.map((f) => f.cite), sample));
  /** The file it came from, empty for pasted text; null for the sample. */
  const [source, setSource] = useState<string | null>(null);
  const [writing, setWriting] = useState(false);
  const [text, setText] = useState("");
  const [problem, setProblem] = useState("");
  const [only, setOnly] = useState<Mark | null>(null);
  const [over, setOver] = useState(false);
  /** The day the list was printed, known once it is. */
  const [day, setDay] = useState("");
  const run = useRef(0);
  const summary = useRef<HTMLParagraphElement>(null);

  const marks = rows.flatMap((row) => (row.finding ? [row.finding.mark] : []));
  const waiting = rows.length - marks.length;
  const shown = only ? rows.filter((row) => row.finding?.mark === only) : rows;

  const check = async (brief: string, from: string) => {
    const mine = ++run.current;
    setProblem("");
    try {
      const cites = readBrief(brief, await loadShelves());
      if (mine !== run.current) return;
      if (cites.length === 0) {
        setProblem("There’s no citation to a case in that.");
        return;
      }
      const now = new Date();
      setRows(rowsOf(brief, cites, cites.map((cite) => (placeToOpen(cite) ? null : judge(cite, undefined, now)))));
      setSource(from);
      setOnly(null);
      setWriting(false);
      requestAnimationFrame(() => summary.current?.focus());
      await Promise.all(
        cites.map(async (cite) => {
          const place = placeToOpen(cite);
          if (!place) return;
          const finding = judge(cite, await openVolume(place.book, place.volume), now);
          if (mine === run.current) setRows((all) => all.map((row) => (row.cite === cite ? { ...row, finding } : row)));
        }),
      );
    } catch {
      if (mine === run.current) setProblem("That didn’t load. Check your connection and try again.");
    }
  };

  const open = async (file: File | undefined) => {
    if (!file) return;
    if (/\.pdf$/i.test(file.name)) return setProblem(PDF);
    const words = await file
      .arrayBuffer()
      .then((bytes) => readWord(new Uint8Array(bytes)))
      .catch(() => null);
    if (words === null) return setProblem(NOT_WORD);
    await check(words, file.name);
  };

  const print = () => {
    flushSync(() => setDay(new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })));
    document.body.classList.add("is-printing-cites");
    addEventListener("afterprint", () => document.body.classList.remove("is-printing-cites"), { once: true });
    window.print();
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (text.trim()) void check(text, "");
  };
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    void open(e.dataTransfer.files[0]);
  };

  return (
    <section id="brief" aria-labelledby="brief-title" className={clsx("scroll-mt-16", SECTION_Y)}>
      <Shell className="brief-shell">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
          <h2 id="brief-title" className={clsx(H2, "max-w-[19ch]")}>
            Now the whole brief, <Soft>citation by citation.</Soft>
          </h2>
          <div className="lg:w-[430px] lg:shrink-0 lg:pb-1">
            <p className={LEDE}>It’s read in your browser and never sent to us. We’re only asked which volumes to open.</p>
            <div className="mt-5 flex flex-wrap gap-3">
              <button type="button" className={siteButton("primary")} onClick={() => setWriting(true)}>
                Paste your brief
              </button>
              <label className={siteButton("secondary", "cursor-pointer has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-cta")}>
                Open a Word file
                <input
                  type="file"
                  accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  className="sr-only"
                  onChange={(e) => {
                    void open(e.target.files?.[0]);
                    // The same file can be opened again once it's been changed.
                    e.target.value = "";
                  }}
                />
              </label>
            </div>
          </div>
        </div>

        <p role="alert" className="mt-6 text-[16px] font-medium text-ink empty:hidden">
          {problem}
        </p>

        {writing ? (
          <form onSubmit={submit} className="brief-sheet brief-writing">
            <label htmlFor="brief-words" className="sr-only">
              Your brief
            </label>
            <textarea
              id="brief-words"
              autoFocus
              value={text}
              onChange={(e) => setText(e.target.value)}
              onPaste={(e) => {
                // A brief pasted onto the empty page is checked at once.
                if (!text.trim()) void check(e.clipboardData.getData("text"), "");
              }}
              spellCheck={false}
              placeholder="Paste it here."
            />
            <div className="brief-go">
              <button type="submit" className={siteButton("primary")}>
                Check it
              </button>
              <button type="button" className={siteButton("secondary")} onClick={() => setWriting(false)}>
                Cancel
              </button>
            </div>
          </form>
        ) : (
          <>
            <div className="brief-top">
              <p ref={summary} role="status" tabIndex={-1} className="text-[17px] leading-7 font-medium text-ink outline-none">
                {waiting > 0 ? `Checking ${rows.length} ${rows.length === 1 ? "citation" : "citations"}` : tally(marks)}
              </p>
              {waiting > 0 ? (
                <p aria-hidden="true" className="text-[15px] text-ink-2">
                  {marks.length} of {rows.length} done
                </p>
              ) : (
                <button type="button" onClick={print} className="brief-print-it">
                  Print the list
                </button>
              )}
            </div>
            {rows.length >= LONG && waiting === 0 ? (
              <div role="group" aria-label="Which citations to show" className="mt-3 flex flex-wrap gap-2">
                {[null, ...ORDER.filter((mark) => marks.includes(mark))].map((mark) => (
                  <button key={mark ?? "all"} type="button" aria-pressed={only === mark} onClick={() => setOnly(mark)} className="brief-only">
                    {mark ? MARKS[mark].filter : "All"} {mark ? marks.filter((m) => m === mark).length : rows.length}
                  </button>
                ))}
              </div>
            ) : null}
            <ol
              className="brief-sheet"
              data-over={over || undefined}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(true);
              }}
              onDragLeave={() => setOver(false)}
              onDrop={drop}
            >
              {shown.map((row) => (
                <BriefRow key={`${row.cite.start}`} row={row} />
              ))}
            </ol>
          </>
        )}
        {source === null && !writing ? (
          <p className="mt-5 text-[14px] leading-6 text-muted">A sample. A chatbot made up the first three citations for a real case, and we wrote the sentences around them.</p>
        ) : null}
        <PrintedList rows={rows} source={source} day={day} />
      </Shell>
    </section>
  );
}

function BriefRow({ row: { cite, excerpt, finding } }: { row: Row }) {
  const pages = finding && finding.mark !== "right" ? pagesFor(finding) : null;
  const mark = finding ? MARKS[finding.mark] : null;
  // A volume we can't open lies closed; one that was never printed is an outline. A database's number has no book at all.
  const closed = finding && !pages && finding.mark !== "right" && cite.book ? (finding.mark === "wrong" && !finding.place ? "never" : "shut") : null;
  return (
    <li className="brief-row" data-mark={finding?.mark ?? "wait"}>
      <p className="brief-text" data-opens={excerpt.opens || undefined}>
        {excerpt.cut ? "… " : ""}
        {excerpt.lead}
        {excerpt.lead ? " " : ""}
        <span className="brief-cite">
          {pieces(excerpt.words, cite, finding?.fixes ?? []).map((piece, i) =>
            piece.name ? (
              <i key={i}>{piece.text}</i>
            ) : piece.now === undefined ? (
              <span key={i}>{piece.text}</span>
            ) : (
              <span key={i}>
                <s className="brief-was">{piece.text}</s>
                {piece.now ? <b className="brief-now"> {piece.now}</b> : null}
              </span>
            ),
          )}
        </span>
        {excerpt.tail}
      </p>
      {mark ? <Pen stroke={mark.stroke} className="brief-mark" /> : null}
      <div className="brief-book" data-bare={(finding && !pages && !closed) || undefined}>
        {pages ? <Corner pages={pages} /> : closed ? <Flat abbr={cite.abbr} volume={cite.volume} never={closed === "never"} /> : null}
        {finding ? (
          <p className="brief-said">
            <span className="sr-only">{mark!.word}: </span>
            <b>
              <SaidText said={finding.said} />
            </b>{" "}
            {finding.notes.map((note, i) => (
              <span key={i}>
                <SaidText said={note} />{" "}
              </span>
            ))}
            {finding.link ? (
              <a href={finding.link.href} target="_blank" rel="noreferrer">
                {/* Beside its own citation, "Open it" is enough to see; the rest is said to those who can't. */}
                {finding.link.label.replace(" on CourtListener", "")}
                <span className="sr-only">
                  {finding.link.label.startsWith("Open") ? " on CourtListener" : ""}, {cite.name ?? `${cite.volume} ${cite.abbr} ${cite.page}`}
                </span>
              </a>
            ) : null}
          </p>
        ) : (
          <p className="brief-said brief-wait">
            Opening {cite.volume} {cite.abbr}
          </p>
        )}
      </div>
    </li>
  );
}

/** The top corner of the page asked for, copied from the book: its number in a ring, its heading, and the pen's word. */
function Corner({ pages }: { pages: Pages }) {
  const left = pages.side === "left";
  const number = (
    <span className="cites-no">
      {pages.page}
      <Pen stroke="ring" className="cites-circled" />
    </span>
  );
  return (
    <div aria-hidden="true" className="corner" data-side={pages.side}>
      <div className="corner-page">
        <p className="cites-head">
          {left ? number : null}
          <span className="cites-name">{(left ? pages.leftHead : pages.rightHead).replace("Cite as: ", "")}</span>
          {left ? null : number}
        </p>
        <p className="cites-cite">{left ? "" : pages.citeAs}</p>
        <span className="corner-print" />
      </div>
      <span className="corner-pen">{pages.pen}</span>
    </div>
  );
}

/** A closed volume lying on its side. */
export function Flat({ abbr, volume, never = false }: { abbr: string; volume: number | string; never?: boolean }) {
  return (
    <div aria-hidden="true" className={clsx("flat", never && "flat-never")} data-binding={bindingOf(abbr)}>
      <b>{abbr}</b>
      <b>{volume}</b>
    </div>
  );
}

// ------------------------------------------------------------------------------------------------------------- on paper

/** The list as it goes in the file: every citation, what's at its page, and where to read it. Seen only in print. */
function PrintedList({ rows, source, day }: { rows: Row[]; source: string | null; day: string }) {
  return (
    <div className="cites-print-list">
      <h2>Citations checked{source === null ? ": sample brief" : source ? `: ${source}` : ""}</h2>
      <p>
        {day}. Checked against Harvard’s Caselaw Access Project with Spector’s free citation checker. It says whose case is printed at each page, not whether the case is still good law.
      </p>
      <table>
        <thead>
          <tr>
            <th scope="col">Citation</th>
            <th scope="col">What we found</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(({ cite, excerpt, finding }) => (
            <tr key={cite.start}>
              <td>{excerpt.words}</td>
              <td>
                {finding ? (
                  <>
                    <b>{MARKS[finding.mark].word}.</b> {[finding.said, ...finding.notes].map(plainText).join(" ")}
                    {finding.link ? <span>{decodeURI(finding.link.href)}</span> : null}
                  </>
                ) : (
                  "Not checked yet."
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
