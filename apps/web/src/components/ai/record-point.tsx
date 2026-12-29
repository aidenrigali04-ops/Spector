import type { RecordLink } from "@spector/core";
import { RecordLinks } from "./record-links";

/** One thing said from the firm's records: the sentence, the records it's from, and what in it isn't in them. */
export const RecordPoint = ({ point: { text, records, unsure } }: { point: { text: string; records: readonly RecordLink[]; unsure: readonly string[] } }) => (
  <li className="flex flex-col gap-0.5">
    <p className="break-words">{text}</p>
    <p className="flex flex-wrap gap-x-3 leading-6">
      <RecordLinks records={records} />
    </p>
    {unsure.length ? <p className="text-xs text-chip-warn-ink">Check against where it comes from: {unsure.join(", ")}</p> : null}
  </li>
);
