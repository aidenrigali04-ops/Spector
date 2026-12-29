import type { RecordLink } from "@spector/core";
import { clsx } from "clsx";
import { ArrowUpRight } from "lucide-react";
import { FOCUS_RING } from "../ui";

/** The firm's records something said rests on, each opening in a new tab: what's on the page stays as it is. */
export function RecordLinks({ records }: { records: readonly RecordLink[] }) {
  return records.map((r) => (
    <a
      key={`${r.href} ${r.title}`}
      href={r.href}
      target="_blank"
      rel="noopener"
      title={r.title === r.of ? r.title : `${r.title}, ${r.of}`}
      aria-label={`Open ${r.title}${r.title === r.of ? "" : `, ${r.of}`}, in a new tab`}
      className={clsx("inline-flex max-w-full items-center gap-0.5 rounded-sm text-xs text-cta-ink underline-offset-2 hover:underline", FOCUS_RING)}
    >
      <span className="truncate">{r.title}</span>
      <ArrowUpRight aria-hidden className="size-3 shrink-0" />
    </a>
  ));
}

/** What of the firm's records an answer went without. */
export function NotRead({ notRead }: { notRead: readonly string[] }) {
  return notRead.length ? <p className="text-xs text-muted">{notRead.join(" ")}</p> : null;
}
