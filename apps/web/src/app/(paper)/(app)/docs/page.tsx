import type { Metadata } from "next";
import { ModuleView } from "@/components/module-view";

export const metadata: Metadata = { title: "Docs" };

export default function DocsPage() {
  return <ModuleView slug="docs" />;
}
