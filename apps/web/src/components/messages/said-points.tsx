"use client";

import { checkAgainst, isAfter, PART_TITLES, inParts, type MessageRow, type SaidLink, type SaidPoint } from "@spector/core/messages";
import Link from "next/link";
import { RecordLinks } from "@/components/ai/record-links";
import { FOCUS_RING } from "@/components/ui";
import { cn } from "@/lib/cn";

/* The points Spector says something in, in Messages, each leading to the messages it rests on. */

/** What has become of a message since it was read at `to`, by the messages on the screen as they are now. */
const since = (rows: readonly MessageRow[], to: string, id: string) => {
  const now = rows.find((r) => r.id === id);
  return now?.deletedAt ? "deleted since" : now?.editedAt && isAfter(now.editedAt, to) ? "edited since" : null;
};

/** Points, each leading to the messages it rests on, under what they are. */
export function SaidPoints({
  points,
  channelId,
  rows,
  to,
  titles: Title = "h4",
}: {
  points: readonly SaidPoint[];
  /** Null when each message says which conversation it's in. */
  channelId: string | null;
  rows: readonly MessageRow[];
  to: string;
  titles?: "h4" | "h5";
}) {
  return inParts(points).map(({ part, points: its }) => (
    <div key={part ?? "all"} className="flex flex-col gap-1.5">
      {part ? <Title className="text-xs font-semibold text-ink-2">{PART_TITLES[part]}</Title> : null}
      <ul className="flex flex-col gap-2">
        {its.map((point, i) => (
          <li key={i} className="flex flex-col gap-0.5">
            <p className="break-words">{point.text}</p>
            {point.from.length ? <SaidLinks from={point.from} channelId={channelId} rows={rows} to={to} /> : null}
            {point.records?.length ? (
              <p className="flex flex-wrap gap-x-3 leading-6">
                <RecordLinks records={point.records} />
              </p>
            ) : null}
            {point.unsure.length ? (
              <p className="text-xs text-chip-warn-ink">
                {checkAgainst(point)}: {point.unsure.join(", ")}
              </p>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  ));
}

/** The messages something rests on, read at `to`. */
export const SaidLinks = ({ from, channelId, rows, to }: { from: readonly SaidLink[]; channelId: string | null; rows: readonly MessageRow[]; to: string }) => (
  <p className="flex flex-wrap gap-x-3">
    {from.map((m) => (
      <SaidBy key={m.id} message={m} channelId={channelId} since={since(rows, to, m.id)} />
    ))}
  </p>
);

/** "Sam Ortiz, Mon, Dec 28, 2:14 PM", and where when that isn't here: to the message. */
function SaidBy({ message: { id, by, at, text, where, channelId: its }, channelId, since }: { message: SaidLink; channelId: string | null; since: string | null }) {
  return (
    <Link
      href={`/messages/${its ?? channelId}?m=${id}`}
      title={text.replace(/\s+/g, " ").slice(0, 400)}
      className={cn("max-w-full truncate rounded-sm text-xs leading-6 text-cta-ink underline-offset-2 hover:underline", FOCUS_RING)}
    >
      <span className="sr-only">Go to the message from </span>
      {by}
      {where ? ` in ${where}` : null}, {at}
      {since ? ` (${since})` : null}
    </Link>
  );
}
