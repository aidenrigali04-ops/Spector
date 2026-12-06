import type { ActivityRow } from "@spector/db";
import { activityLine, activityTime } from "@/lib/activity-copy";

/** A matter's trail, newest first (the repo orders and caps it at 50). */
export function ActivityList({ rows }: { rows: readonly ActivityRow[] }) {
  if (rows.length === 0) return <p className="text-body">No activity yet.</p>;
  return (
    <ul className="flex flex-col border-t border-border">
      {rows.map((a) => (
        <li key={a.id} className="flex flex-col gap-0.5 border-b border-border px-3 py-3">
          <span className="text-small break-words">{activityLine(a)}</span>
          <time dateTime={a.at} className="text-caption text-muted-foreground">
            {activityTime(a.at)}
          </time>
        </li>
      ))}
    </ul>
  );
}
