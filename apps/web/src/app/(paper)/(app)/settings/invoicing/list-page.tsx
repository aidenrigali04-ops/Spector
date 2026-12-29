import type { Queryable } from "@spector/db";
import { Callout } from "@/components/ui";
import { seesBillingOn } from "@/server/billing/invoices";
import { hasBillingLists } from "@/server/billing/lists";
import { asViewer } from "@/server/sql";
import { administers } from "@/server/viewer";

/** One of the firm's lists for whoever sees billing, or why it isn't there. */
export async function FirmList<T>({
  read,
  has = hasBillingLists,
  children,
}: {
  read: (q: Queryable, firmId: string) => Promise<T>;
  /** Whether the live database has the list yet. */
  has?: (q: Queryable) => Promise<boolean>;
  children: (list: T, canManage: boolean) => React.ReactNode;
}) {
  const { sees, list, admin } = await asViewer(async (q, v) => {
    const sees = await seesBillingOn(q, v.firm.id);
    return { sees, admin: administers(v.role), list: sees && (await has(q)) ? await read(q, v.firm.id) : null };
  });
  if (!sees) return <Callout title="Invoicing isn't open to your role">Owners, admins, billing and attorneys see these settings.</Callout>;
  if (!list) return <Callout title="This list opens in a few minutes">Spector is being updated. Reload the page shortly.</Callout>;
  return children(list, admin);
}
