import { ExternalLink } from "lucide-react";
import type { OutsideRecord } from "@/server/crm/outside-records";
import { Prop } from "./record-parts";

const OPEN = { company: "Open company", contact: "Open contact" } as const;

/** HubSpot can have one client twice: the second company is "Open company 2". */
const numbered = (records: OutsideRecord[], at: number) => {
  const before = records.slice(0, at).filter((r) => r.kind === records[at]!.kind).length;
  return before ? ` ${before + 1}` : null;
};

/** "From HubSpot", among what a client's or a person's record says about them. Only a record that's linked has it. */
export function OutsideRecords({ records }: { records: OutsideRecord[] }) {
  if (!records.length) return null;
  return (
    <Prop label={records[0]!.made ? "From HubSpot" : "Also in HubSpot"}>
      <span className="flex flex-wrap gap-x-3">
        {records.map((r, i) => (
          <a key={r.id} href={r.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-sm py-0.5 text-cta-ink hover:underline">
            {OPEN[r.kind]}
            {numbered(records, i)}
            <ExternalLink aria-hidden className="size-3.5" />
            <span className="sr-only">in HubSpot, in a new tab</span>
          </a>
        ))}
      </span>
    </Prop>
  );
}
