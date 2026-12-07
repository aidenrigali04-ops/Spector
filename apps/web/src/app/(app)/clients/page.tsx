import type { Metadata } from "next";
import { ModuleView } from "@/components/module-view";

export const metadata: Metadata = { title: "Clients" };

export default function ClientsPage() {
  return <ModuleView slug="clients" />;
}
