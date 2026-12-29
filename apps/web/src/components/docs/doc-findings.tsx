"use client";

import { addDays, zonedParts } from "@spector/core";
import { versionTime, type ChangeFinding, type DateFinding, type DocChange, type DocFindings, type DocRecordCheck, type FindingKind, type PassageLink, type RecordPair } from "@spector/core/docs";
import { clsx } from "clsx";
import { useRef, useState, type ReactNode } from "react";
import { NotRead, RecordLinks } from "../ai/record-links";
import { Button, FOCUS_RING, Menu, MenuContent, MenuItem, MenuLabel, MenuTrigger } from "../ui";
import { PassageButton } from "./passage-button";
import { askVersions, VERSION_MESSAGES, type VersionView } from "./versions-data";

/*
 * What Spector finds in a document (Slice 8, Task 38), in its panel: the defined terms, with what's wrong with them
 * first; the dates, each of which can be put on the calendar; and what changed since a version. Every line links to
 * the text. A date goes to the calendar's own new-event page, where the person looks at it and saves it. And its amounts,
 * dates and names against the firm's records, each linked to both places.
 */

/** What to look for. `said` is how the panel shows it was asked. */
export interface FindingAsk {
  kind: FindingKind | "records";
  said: string;
  /** The version to compare with. */
  version?: string;
}

const TERMS: FindingAsk = { kind: "terms", said: "Defined terms" };
const DATES: FindingAsk = { kind: "dates", said: "Dates and deadlines" };
const RECORDS: FindingAsk = { kind: "records", said: "Check against the records" };
export const WHAT_CHANGED = "What changed";
/** Versions listed in the menu: the latest, and those with a name. */
const VERSIONS_SHOWN = 15;

export const NONE_FOUND: Record<FindingAsk["kind"], string> = {
  terms: "Spector found no defined terms in the document.",
  dates: "Spector found no dates or deadlines to act on in the document.",
  changes: "The text is the same as it was then.",
  records: "Spector found nothing in the document to compare with the records you can open.",
};

/** The things to look for, above the question box. */
export function FindingButtons({ docId, timeZone, disabled, onFind }: { docId: string; timeZone: string; disabled: boolean; onFind: (ask: FindingAsk) => void }) {
  return (
    <div role="group" aria-label="Find in this document" className="mb-2 flex flex-wrap gap-1.5">
      {[TERMS, DATES].map((ask) => (
        <Button key={ask.kind} size="sm" disabled={disabled} onClick={() => onFind(ask)}>
          {ask.kind === "terms" ? "Defined terms" : "Dates"}
        </Button>
      ))}
      <SinceMenu docId={docId} timeZone={timeZone} disabled={disabled} onFind={onFind} />
      <Button size="sm" disabled={disabled} onClick={() => onFind(RECORDS)}>
        Check the records
      </Button>
    </div>
  );
}

/** What changed since which version: the list is read as the menu opens. */
function SinceMenu({ docId, timeZone, disabled, onFind }: { docId: string; timeZone: string; disabled: boolean; onFind: (ask: FindingAsk) => void }) {
  const [versions, setVersions] = useState<VersionView[] | string | null>(null);
  /** The one picked, looked for once the menu has let go of the keyboard. */
  const picked = useRef<FindingAsk | null>(null);
  const read = async () => {
    setVersions(null);
    const answer = await askVersions(docId);
    // The newest is the text as it is.
    setVersions("error" in answer ? VERSION_MESSAGES[answer.error] : answer.versions.slice(1).filter((v, i) => i < VERSIONS_SHOWN || v.name !== null));
  };
  const name = (v: VersionView) => v.name ?? versionTime(new Date(v.savedAt), timeZone);
  return (
    <Menu onOpenChange={(open) => void (open && read())}>
      <MenuTrigger asChild>
        <Button size="sm" disabled={disabled}>
          {WHAT_CHANGED}
        </Button>
      </MenuTrigger>
      <MenuContent
        align="end"
        className="z-[calc(var(--z-modal)+1)] max-w-72"
        onCloseAutoFocus={(e) => {
          if (!picked.current) return;
          e.preventDefault();
          onFind(picked.current);
          picked.current = null;
        }}
      >
        <MenuLabel>Since</MenuLabel>
        {Array.isArray(versions) && versions.length ? (
          versions.map((v) => (
            <MenuItem key={v.id} onSelect={() => void (picked.current = { kind: "changes", said: `What changed since ${name(v)}?`, version: v.id })}>
              <span className="flex min-w-0 flex-col">
                <span className="truncate">{name(v)}</span>
                <span className="truncate text-xs text-muted">{[v.name ? versionTime(new Date(v.savedAt), timeZone) : null, v.authorName].filter(Boolean).join(" · ")}</span>
              </span>
            </MenuItem>
          ))
        ) : (
          <MenuItem disabled>{typeof versions === "string" ? versions : versions ? "There's no earlier version yet." : "Reading the versions…"}</MenuItem>
        )}
      </MenuContent>
    </Menu>
  );
}

export interface FindingsProps {
  findings: Extract<DocFindings, { status: "terms" | "dates" | "changes" }>;
  onGoTo: (link: PassageLink) => void;
  doc: { id: string; title: string; matterId: string | null; timeZone: string };
}

export function Findings({ findings, onGoTo, doc }: FindingsProps) {
  if (findings.status === "terms") return <Terms {...findings} onGoTo={onGoTo} />;
  if (findings.status === "dates")
    return (
      <div className="flex flex-col gap-3">
        <ul className="flex flex-col gap-3">
          {findings.dates.map((d, i) => (
            <li key={i} className="flex flex-col gap-1">
              <p>
                <strong className="font-semibold">{d.words}</strong>: {d.what}
              </p>
              <Links links={[d.from]} onGoTo={onGoTo}>
                {d.suggested ? <OnlySuggested /> : null}
                <AddToCalendar date={d} doc={doc} />
              </Links>
              <Unsure of={d.unsure} />
            </li>
          ))}
        </ul>
        <LeftOut n={findings.dropped} />
      </div>
    );
  return (
    <div className="flex flex-col gap-4">
      {findings.points.length ? (
        <ul className="flex flex-col gap-3">
          {findings.points.map((point, i) => (
            <li key={i} className="flex flex-col gap-1">
              <p>{point.what}</p>
              <Changes changes={point.changes} onGoTo={onGoTo} />
              <Unsure of={point.unsure} />
            </li>
          ))}
        </ul>
      ) : null}
      {findings.rest.length ? (
        <section className="flex flex-col gap-1">
          <h3 className="text-xs font-semibold text-ink">{findings.points.length ? "Also changed" : "Changed"}</h3>
          <Changes changes={findings.rest} onGoTo={onGoTo} />
        </section>
      ) : null}
    </div>
  );
}

/** The document against the firm's records: what differs, with both places, and what's the same behind a line. */
export function RecordCheck({ check: { differ, agree, unclear, dropped }, notRead, onGoTo }: { check: Extract<DocRecordCheck, { status: "compared" }>; notRead: readonly string[]; onGoTo: (link: PassageLink) => void }) {
  return (
    <div className="flex flex-col gap-3">
      {differ.length ? (
        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold text-ink">Different in the records</h3>
          <ul className="flex flex-col gap-3">
            {differ.map((pair, i) => (
              <Pair key={i} pair={pair} onGoTo={onGoTo}>
                {pair.same.length ? (
                  <p className="flex min-h-6 flex-wrap items-center gap-x-3 gap-y-2 text-xs text-muted">
                    The same as here in
                    <RecordLinks records={pair.same} />
                  </p>
                ) : null}
              </Pair>
            ))}
          </ul>
        </section>
      ) : agree.length ? (
        <p>{unclear.length ? "Nothing Spector could compare is different in the records." : "Everything Spector compared is the same in the records."}</p>
      ) : null}
      {unclear.length ? (
        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold text-ink">Compare these yourself</h3>
          <p className="text-xs text-muted">Spector can&apos;t tell whether these are the same.</p>
          <ul className="flex flex-col gap-3">
            {unclear.map((pair, i) => (
              <Pair key={i} pair={pair} onGoTo={onGoTo} />
            ))}
          </ul>
        </section>
      ) : null}
      {agree.length ? (
        <details>
          <summary className={clsx("cursor-pointer rounded-sm text-xs font-semibold text-ink", FOCUS_RING)}>{agree.length} the same</summary>
          <ul className="mt-2 flex flex-col gap-3">
            {agree.map((pair, i) => (
              <Pair key={i} pair={pair} onGoTo={onGoTo} />
            ))}
          </ul>
        </details>
      ) : null}
      <LeftOut n={dropped} />
      <p className="text-xs text-muted">Only what Spector found in both is here. Drafts, and what&apos;s void, declined or expired, weren&apos;t read.</p>
      <NotRead notRead={notRead} />
    </div>
  );
}

/** One thing the document and a record both state, in the words of each, with where they are. */
const Pair = ({ pair, onGoTo, children }: { pair: RecordPair; onGoTo: (link: PassageLink) => void; children?: ReactNode }) => (
  <li className="flex flex-col gap-1">
    <p className="font-semibold">{pair.about}</p>
    <Side says={`Here: “${pair.words}”`}>
      <PassageButton link={pair.from} onGoTo={onGoTo} />
      {pair.suggested ? <OnlySuggested /> : null}
    </Side>
    <Side says={`On file: “${pair.says}”`}>
      <RecordLinks records={[pair.record]} />
      {pair.mark ? <span className="text-xs text-chip-warn-ink">{pair.mark}</span> : null}
    </Side>
    {children}
  </li>
);

/** The document doesn't say it yet. */
const OnlySuggested = () => <span className="text-xs text-muted">Only suggested</span>;

const Side = ({ says, children }: { says: string; children: ReactNode }) => (
  // Tall enough that the link in it is no nearer than a fingertip to the next one's.
  <div className="flex min-h-6 flex-wrap items-center gap-x-3 gap-y-2">
    <span>{says}</span>
    {children}
  </div>
);

const times = (n: number) => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);

function Terms({ terms, loose, dropped, onGoTo }: Extract<DocFindings, { status: "terms" }> & Pick<FindingsProps, "onGoTo">) {
  const twice = terms.filter((t) => t.defined.length > 1);
  const unused = terms.filter((t) => t.uses === 0);
  return (
    <div className="flex flex-col gap-4">
      {twice.length || unused.length || loose.length ? (
        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold text-ink">To check</h3>
          <ul className="flex flex-col gap-3">
            {loose.map((l) => (
              <li key={`loose ${l.term}`} className="flex flex-col gap-1">
                <p>
                  “{l.term}” is used but not defined.{l.meant ? ` It may stand for “${l.meant}”.` : ""}
                </p>
                <Links links={l.used} onGoTo={onGoTo} />
              </li>
            ))}
            {twice.map((t) => (
              <li key={`twice ${t.term}`} className="flex flex-col gap-1">
                <p>
                  “{t.term}” is defined {times(t.defined.length)}.
                </p>
                <Links links={t.defined} onGoTo={onGoTo} />
              </li>
            ))}
            {unused.map((t) => (
              <li key={`unused ${t.term}`} className="flex flex-col gap-1">
                <p>“{t.term}” is defined but never used.</p>
                <Links links={t.defined} onGoTo={onGoTo} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {terms.length ? (
        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-semibold text-ink">Defined in the document</h3>
          <ul className="flex flex-col gap-3">
            {terms.map((t) => (
              <li key={t.term} className="flex flex-col gap-1">
                <p>
                  <strong className="font-semibold">{t.term}</strong>: {t.meaning}
                </p>
                <Links links={t.defined.slice(0, 1)} onGoTo={onGoTo}>
                  {t.uses ? <span className="text-xs text-muted">Used {times(t.uses)}</span> : null}
                </Links>
                <Unsure of={t.unsure} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <LeftOut n={dropped} />
    </div>
  );
}

/** What an answer named that isn't listed. */
const LeftOut = ({ n }: { n: number }) =>
  n ? <p className="text-xs text-muted">{n === 1 ? "One more was" : `${n} more were`} left out: Spector couldn&apos;t find {n === 1 ? "it" : "them"} where it said, or the list was full.</p> : null;

function Links({ links, onGoTo, children }: { links: readonly PassageLink[]; onGoTo: (link: PassageLink) => void; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
      {links.map((link) => (
        <PassageButton key={link.index} link={link} onGoTo={onGoTo} />
      ))}
      {children}
    </div>
  );
}

/** Each change by its words, and where it is now. What was taken out goes to the place it was in. */
function Changes({ changes, onGoTo }: { changes: ChangeFinding["changes"]; onGoTo: (link: PassageLink) => void }) {
  const how = (c: DocChange) => (c.moved ? "Moved:" : c.before === null ? "Added:" : c.after === null ? "Taken out:" : "Changed:");
  return (
    <ul className="flex flex-col gap-1">
      {changes.map((c) => (
        <li key={c.n} className="flex min-w-0">
          {c.at ? (
            <PassageButton link={{ ...c.at, label: c.label, text: c.after ?? c.before ?? "" }} says={how(c)} onGoTo={() => onGoTo(c.at!)} />
          ) : (
            <span className="truncate text-xs text-muted">
              {how(c)} {c.before}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

const Unsure = ({ of }: { of: readonly string[] }) => (of.length ? <p className="text-xs text-chip-warn-ink">Check against the text: {of.join(", ")}</p> : null);

/**
 * The new-event page with this date filled in, for the person to look over and save. One that has gone by isn't offered.
 * Its words go along only for a document on a matter: whoever sees the matter's events can open its documents, and an
 * event on no matter is the whole firm's to see. Then it has the way back to the document, and the person names it.
 */
function AddToCalendar({ date: { date, what, words }, doc }: { date: DateFinding; doc: FindingsProps["doc"] }) {
  if (!date || date < zonedParts(new Date(), doc.timeZone).date) return null;
  const params = new URLSearchParams({
    kind: "deadline",
    allDay: "true",
    start: date,
    end: addDays(date, 1),
    ...(doc.matterId
      ? { title: what.replace(/\.$/, "").slice(0, 300), description: `From “${doc.title}”: ${words}`, matter: doc.matterId }
      : { description: `From a document: ${location.origin}/docs/${doc.id}` }),
  });
  return (
    <a
      href={`/calendar/event/new?${params}`}
      target="_blank"
      rel="noopener"
      aria-label={`Add to calendar: ${words} (opens a new tab)`}
      className="rounded-sm text-xs text-cta-ink underline-offset-2 hover:underline"
    >
      Add to calendar
    </a>
  );
}
