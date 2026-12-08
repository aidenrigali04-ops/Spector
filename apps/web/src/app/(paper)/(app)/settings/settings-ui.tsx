import { Skeleton } from "@/components/ui";

/** A section's title, what it's for, and its one action. */
export function SettingsHeader({
  title,
  children,
  action,
}: {
  title: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <header className="mb-6 flex items-start justify-between gap-6 max-sm:flex-col max-sm:gap-3">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-[-0.01em] text-ink">{title}</h1>
        {children ? <p className="mt-1 max-w-[60ch] text-sm text-muted">{children}</p> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </header>
  );
}

/** Label and value pairs, one per line. */
export function DetailList({ rows }: { rows: { label: string; value: React.ReactNode }[] }) {
  return (
    <dl className="divide-y divide-line rounded-lg border border-line bg-card">
      {rows.map((r) => (
        <div key={r.label} className="flex gap-6 px-4 py-3 text-sm max-sm:flex-col max-sm:gap-1">
          <dt className="w-40 shrink-0 text-muted">{r.label}</dt>
          <dd className="min-w-0 text-ink">{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Rows that breathe while a table loads, in the table's own shape. */
export function TableSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div aria-busy className="rounded-lg border border-line bg-card px-4 py-3">
      <span className="sr-only">Loading</span>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-4 border-line py-2.5 not-first:border-t">
          <Skeleton className="h-3.5 w-24" />
          <Skeleton className="h-3.5 w-32" />
          <Skeleton className="h-3.5 flex-1" />
          <Skeleton className="h-3.5 w-16" />
        </div>
      ))}
    </div>
  );
}

/** A date and time in the firm's time zone, the way a log shows it. */
export function formatWhen(iso: string, timeZone: string) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}
