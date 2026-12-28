import type { Metadata } from "next";
import { notFound, unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { FormPage } from "@/components/crm/form-page";
import { RecordSkeleton } from "@/components/crm/record-frame";
import { EmptyState } from "@/components/ui";
import { formBrand, formToEdit } from "@/server/intake-forms";
import { getViewer } from "@/server/viewer";

export const metadata: Metadata = { title: "Form" };

/** One of the firm's intake forms (Phase 3). */
export default function IntakeFormPage({ params }: PageProps<"/clients/forms/[id]">) {
  return (
    <Suspense fallback={<RecordSkeleton />}>
      <FormLoader params={params} />
    </Suspense>
  );
}

async function FormLoader({ params }: Pick<PageProps<"/clients/forms/[id]">, "params">) {
  const { id } = await params;
  let loaded: [Awaited<ReturnType<typeof formToEdit>>, Awaited<ReturnType<typeof formBrand>>, Awaited<ReturnType<typeof getViewer>>];
  try {
    loaded = await Promise.all([formToEdit(id), formBrand(), getViewer()]);
  } catch (error) {
    unstable_rethrow(error);
    console.error("Couldn't load a form:", error);
    return <EmptyState title="Couldn't load this form">Reload the page to try again.</EmptyState>;
  }
  const [form, brand, viewer] = loaded;
  if (!form) notFound();
  return <FormPage form={form} brand={brand} timeZone={viewer.firm.timezone} now={new Date().toISOString()} />;
}
