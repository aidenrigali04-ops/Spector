import type { Metadata } from "next";
import { ModuleView } from "@/components/module-view";

export const metadata: Metadata = { title: "Agreements" };

export default function AgreementsPage() {
  return <ModuleView slug="agreements" />;
}
