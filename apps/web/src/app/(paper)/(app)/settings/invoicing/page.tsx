import type { Metadata } from "next";
import { Suspense } from "react";
import { BillingSettingsForm, BillingSettingsList } from "@/components/billing/billing-settings";
import { Callout } from "@/components/ui";
import { emailOn } from "@/server/billing/email";
import { seesBillingOn } from "@/server/billing/invoices";
import { hasBillingSettings, readBillingSettingsOn } from "@/server/billing/settings";
import { asViewer } from "@/server/sql";
import { administers } from "@/server/viewer";
import { SettingsHeader, TableSkeleton } from "../settings-ui";

export const metadata: Metadata = { title: "Invoicing settings" };

export default function InvoicingSettingsPage() {
  return (
    <>
      <SettingsHeader title="Invoicing">How the firm&apos;s invoices are numbered, what they say, how time is billed and when clients are reminded.</SettingsHeader>
      <Suspense fallback={<TableSkeleton rows={6} />}>
        <Settings />
      </Suspense>
    </>
  );
}

async function Settings() {
  const { read, sees, admin } = await asViewer(async (q, v) => {
    const sees = await seesBillingOn(q, v.firm.id);
    return { sees, admin: administers(v.role), read: sees && (await hasBillingSettings(q)) ? await readBillingSettingsOn(q, v.firm.id) : null };
  });
  if (!sees) return <Callout title="Invoicing isn't open to your role">Owners, admins, billing and attorneys see these settings.</Callout>;
  if (!read) return <Callout title="These settings open in a few minutes">Spector is being updated. Reload the page shortly.</Callout>;
  return admin ? <BillingSettingsForm initial={read.settings} next={read.next} emailOn={emailOn(process.env)} /> : <BillingSettingsList settings={read.settings} next={read.next} />;
}
