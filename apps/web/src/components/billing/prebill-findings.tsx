"use client";

import type { PrebillFinding } from "@spector/core";
import { Callout } from "../ui";
import { FOCUS_RING } from "../ui/focus";

const LINK = `rounded-sm text-cta-ink ${FOCUS_RING}`;
/** The lines a finding shows; the rest are counted, and it names them all in its own words. */
const SHOWN = 3;

/** Whether a finding is about the draft. The other kind says what it couldn't be compared with. */
export const isFault = (f: PrebillFinding) => f.kind !== "agreement";

/** Under a review's list, or in its place: what the draft was compared with, and what it couldn't be. */
export function PrebillNote({ findings }: { findings: readonly PrebillFinding[] | null }) {
  if (!findings) return <Callout tone="warn">This draft couldn&apos;t be checked against the rest of the file. Close this and review it again.</Callout>;
  const missing = findings.filter((f) => !isFault(f));
  return (
    <div className="flex flex-col gap-1 text-sm text-muted">
      {findings.some(isFault) ? null : <p>Checked against the matter&apos;s other invoices, the rates on file{missing.length ? " and the calendar" : ", the calendar and the signed agreement's fee table"}. Nothing to look at.</p>}
      {missing.map((f) => (
        <p key={f.text}>
          {f.text} <Opens of={f} />
        </p>
      ))}
    </div>
  );
}

const Elsewhere = ({ href, label }: { href: string; label: string }) => (
  <a href={href} target="_blank" rel="noopener" className={`${LINK} underline`}>
    {label}
    <span className="sr-only"> (in a new tab)</span>
  </a>
);
export const OpenAgreement = ({ id, label }: { id: string; label: string }) => <Elsewhere href={`/agreements/${id}`} label={label} />;

function Opens({ of: { opens } }: { of: PrebillFinding }) {
  if (!opens) return null;
  return opens.type === "invoice" ? <Elsewhere href={`/invoices/${opens.id}`} label={opens.label} /> : <OpenAgreement id={opens.id} label={opens.label} />;
}

/** The lines something is about, in their own words. In the editor each goes to that line. */
export function LineLinks({ at, lines, onLine }: { at: readonly number[]; lines: readonly { description: string }[]; onLine?: (n: number) => void }) {
  if (!at.length) return null;
  return (
    <ul className="my-0.5 flex list-none flex-col text-xs">
      {at.slice(0, SHOWN).map((n) => {
        const words = `Line ${n}: ${lines[n - 1]?.description.trim() || "no description"}`;
        return (
          <li key={n} className="flex min-w-0">
            {onLine ? (
              <button type="button" onClick={() => onLine(n)} className={`min-h-6 min-w-0 truncate text-left hover:underline ${LINK}`}>
                {words}
              </button>
            ) : (
              <span className="min-w-0 truncate py-0.5 text-muted">{words}</span>
            )}
          </li>
        );
      })}
      {at.length > SHOWN ? <li className="py-0.5 text-muted">{at.length - SHOWN} more</li> : null}
    </ul>
  );
}

/**
 * What the pre-bill check found on a draft (M5, Slice 6), as items of a list: what is wrong, the lines it's about in
 * their own words, and what to open to look at it. In the editor a line goes to that line.
 */
export function PrebillItems({ findings, lines, onLine }: { findings: readonly PrebillFinding[]; lines: readonly { description: string }[]; onLine?: (n: number) => void }) {
  return findings.filter(isFault).map((f) => (
    <li key={`${f.kind} ${f.text}`}>
      {f.text} <Opens of={f} />
      <LineLinks at={f.lines} lines={lines} onLine={onLine} />
    </li>
  ));
}
