import type { ActivityRow } from "@spector/db";
import { activityLine, activityTime } from "@/lib/activity-copy";
import { cn } from "@/lib/cn";
import { ROW, ROW_ITEM, RowCard } from "./firm-body";

/** A matter's trail, newest first (the repo orders and caps it at 50). */
export function ActivityList({ rows }: { rows: readonly ActivityRow[] }) {
  if (rows.length === 0) return <p className="text-body">No activity yet.</p>;
  return (
    <RowCard>
      {rows.map((a) => (
        <li key={a.id} className={cn("flex flex-col gap-1", ROW_ITEM, ROW)}>
          <span className="text-small break-words">{activityLine(a)}</span>
          <time dateTime={a.at} className="text-caption text-muted-foreground">
            {activityTime(a.at)}
          </time>
        </li>
      ))}
    </RowCard>
  );
}
