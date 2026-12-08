import type { Metadata } from "next";
import { ModuleView } from "@/components/module-view";

export const metadata: Metadata = { title: "Invoices" };

export default function InvoicesPage() {
  return <ModuleView slug="invoices" />;
}
