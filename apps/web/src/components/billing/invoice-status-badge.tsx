import { DISPLAY_STATUS_LABELS, type DisplayStatus } from "@spector/core";
import { STATUS_TONES } from "@/lib/billing";
import { Badge } from "../ui";

/** The status as a pill: always the word, the colour only with it. A past-due one says by how many days. */
export function InvoiceStatusBadge({ status, daysPastDue }: { status: DisplayStatus; daysPastDue: number }) {
  const title = status === "past_due" && daysPastDue > 0 ? `${daysPastDue} ${daysPastDue === 1 ? "day" : "days"} past due` : undefined;
  return (
    <Badge tone={STATUS_TONES[status]} title={title}>
      {DISPLAY_STATUS_LABELS[status]}
    </Badge>
  );
}
