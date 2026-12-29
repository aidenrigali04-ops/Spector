import type { RecordLink } from "@spector/core";
import { clsx } from "clsx";
import { ArrowUpRight } from "lucide-react";
import { Fragment } from "react";
import { FOCUS_RING } from "../ui";

const LINK = "inline-flex max-w-full items-center gap-0.5 rounded-sm text-xs text-cta-ink underline-offset-2 hover:underline";

/**
 * The firm's records something said rests on, each opening in a new tab: what's on the page stays as it is. `here` is
 * for one that's on this page already: what opens it, or null.
 */
export function RecordLinks({ records, here }: { records: readonly RecordLink[]; here?: (r: RecordLink) => (() => void) | null }) {
  return records.map((r, i) => {
    const open = here?.(r);
    if (open)
      return (
        <Fragment key={`${i} ${r.href}`}>
          <button type="button" onClick={open} className={clsx(LINK, FOCUS_RING)}>
            <span className="truncate">{r.title}</span>
          </button>
          <Mark of={r} />
        </Fragment>
      );
    return (
      <Fragment key={`${i} ${r.href}`}>
        <a
          href={r.href}
          target="_blank"
          rel="noopener"
          title={r.title === r.of ? r.title : `${r.title}, ${r.of}`}
          aria-label={`Open ${r.title}${r.title === r.of ? "" : `, ${r.of}`}, in a new tab`}
          className={clsx(LINK, FOCUS_RING)}
        >
          <span className="truncate">{r.title}</span>
          <ArrowUpRight aria-hidden className="size-3 shrink-0" />
        </a>
        <Mark of={r} />
      </Fragment>
    );
  });
}

/** What to know before relying on it: "Needs review" of a page that wasn't read well, "Client-reported" of a fact. */
const Mark = ({ of }: { of: RecordLink }) => (of.mark ? <span className="text-xs text-chip-warn-ink">{of.mark}</span> : null);

/** What of the firm's records an answer went without. */
export function NotRead({ notRead }: { notRead: readonly string[] }) {
  return notRead.length ? <p className="text-xs text-muted">{notRead.join(" ")}</p> : null;
}
