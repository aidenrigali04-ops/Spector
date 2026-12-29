import Link from "next/link";
import { saveProperty, type SaveInput, type SaveResult } from "@/app/(paper)/(app)/clients/property-actions";

/* What the data quality list's tabs share. */

export const OFFLINE = "Couldn't reach Spector. Check your connection and try again.";

/** Saves a suggestion as the edit it is; null when Spector couldn't be reached. */
export const save = (input: SaveInput): Promise<SaveResult | null> => saveProperty(input).catch(() => null);

export const Actions = ({ children }: { children: React.ReactNode }) => <div className="flex flex-col items-end gap-1.5 md:flex-row md:justify-end">{children}</div>;

export function RecordLink({ href, name, detail }: { href: string; name: string; detail?: string }) {
  return (
    <div className="flex min-w-0 flex-col">
      <Link href={href} className="truncate rounded-sm font-medium text-ink underline-offset-2 hover:text-cta-ink hover:underline">
        {name}
      </Link>
      {detail ? <span className="text-xs text-muted">{detail}</span> : null}
    </div>
  );
}
