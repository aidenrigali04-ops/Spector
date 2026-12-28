import type { Metadata } from "next";
import { redirect, unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { FormsSkeleton } from "@/components/crm/forms-index";
import { NewForm } from "@/components/crm/new-form";
import { EmptyState } from "@/components/ui";
import { profileAreas } from "@/server/firm-profile";
import { firmForms, formBrand } from "@/server/intake-forms";

export const metadata: Metadata = { title: "New form" };

/** A new intake form, from a ready-made one (Phase 3). */
export default function NewFormPage() {
  return (
    <Suspense fallback={<FormsSkeleton title="New form" />}>
      <NewFormLoader />
    </Suspense>
  );
}

async function NewFormLoader() {
  let loaded: [Awaited<ReturnType<typeof firmForms>>, Awaited<ReturnType<typeof formBrand>>, Awaited<ReturnType<typeof profileAreas>>];
  try {
    loaded = await Promise.all([firmForms(), formBrand(), profileAreas()]);
  } catch (error) {
    unstable_rethrow(error);
    console.error("Couldn't load the form templates:", error);
    return <EmptyState title="Couldn't load the templates">Reload the page to try again.</EmptyState>;
  }
  const [{ canEdit, isFirm, hasGeneral }, brand, areas] = loaded;
  // Owners and admins of a firm make its forms: anyone else is shown the ones there are.
  if (!canEdit || !isFirm) redirect("/clients/forms");
  return <NewForm areas={areas} brand={brand} hasGeneral={hasGeneral} />;
}
