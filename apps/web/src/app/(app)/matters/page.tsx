import type { Metadata } from "next";
import { ModuleView } from "@/components/module-view";

export const metadata: Metadata = { title: "Matters" };

export default function MattersPage() {
  return <ModuleView slug="matters" />;
}
