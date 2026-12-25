import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { IntakeFormView, IntakeSkeleton, NoIntakeForm } from "@/components/intake/intake-form";
import { KeepsEarly } from "@/components/shell/keeps-early";
import { intakePhone } from "@/server/intake";
import { formsAt } from "@/server/intake-forms";
import { portalFirm } from "@/server/portal/client";

/*
 * A firm's public intake form, at its published portal address. Anyone may open it; what they send becomes a lead in
 * Clients and a conflict check for staff. Kept out of search engines until a firm chooses to list it.
 */
export async function generateMetadata({ params }: PageProps<"/intake/[address]">): Promise<Metadata> {
  const { address } = await params;
  await connection();
  const form = await portalFirm(address).catch(() => null);
  return {
    title: form ? { absolute: `Contact ${form.firm}` } : { absolute: "Contact a firm" },
    robots: { index: false, follow: false },
    referrer: "no-referrer",
  };
}

export default function IntakePage({ params }: PageProps<"/intake/[address]">) {
  return (
    <Suspense fallback={<IntakeSkeleton />}>
      <KeepsEarly>
        <Loader params={params} />
      </KeepsEarly>
    </Suspense>
  );
}

async function Loader({ params }: Pick<PageProps<"/intake/[address]">, "params">) {
  const { address } = await params;
  // A firm may publish or change its brand at any time: read fresh, never prerendered.
  await connection();
  const [form, forms, phone] = await Promise.all([portalFirm(address), formsAt(address), intakePhone(address)]);
  if (!form) return <NoIntakeForm />;
  return <IntakeFormView address={address} form={form} forms={forms} phone={phone} />;
}
