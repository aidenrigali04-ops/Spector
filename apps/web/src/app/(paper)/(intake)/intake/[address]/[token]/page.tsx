import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { FormAnswered, FormLinkOver, IntakeFormView, IntakeSkeleton, NoIntakeForm } from "@/components/intake/intake-form";
import { KeepsEarly } from "@/components/shell/keeps-early";
import { intakePhone } from "@/server/intake";
import { formsAt } from "@/server/intake-forms";
import { openIntakeLink } from "@/server/intake-links";
import { portalFirm } from "@/server/portal/client";

/*
 * The intake form a firm sent to a client it has: the public form without the questions the firm can answer itself. What
 * they send goes beside that client. The link is theirs alone, so it's kept out of search engines and of any page they go
 * to from here.
 */
export async function generateMetadata({ params }: PageProps<"/intake/[address]/[token]">): Promise<Metadata> {
  const { address } = await params;
  await connection();
  const form = await portalFirm(address).catch(() => null);
  return {
    title: form ? { absolute: `A few questions from ${form.firm}` } : { absolute: "Contact a firm" },
    robots: { index: false, follow: false },
    referrer: "no-referrer",
  };
}

export default function SentIntakePage({ params }: PageProps<"/intake/[address]/[token]">) {
  return (
    <Suspense fallback={<IntakeSkeleton />}>
      <KeepsEarly>
        <Loader params={params} />
      </KeepsEarly>
    </Suspense>
  );
}

async function Loader({ params }: Pick<PageProps<"/intake/[address]/[token]">, "params">) {
  const { address, token } = await params;
  await connection();
  const [form, phone, link, forms] = await Promise.all([portalFirm(address), intakePhone(address), openIntakeLink(address, token), formsAt(address)]);
  if (!form) return <NoIntakeForm />;
  if (!link) return <FormLinkOver firm={form} phone={phone} />;
  if (link.answered) return <FormAnswered firm={form} phone={phone} />;
  // The one they were sent, while it's live; the general one, or Spector's own, once it isn't.
  const theirs = forms.find((f) => f.id === link.form) ?? forms.find((f) => f.general);
  return <IntakeFormView address={address} form={form} forms={theirs ? [theirs] : undefined} phone={phone} sent={{ token, name: link.name, kind: link.kind, lead: link.lead }} />;
}
