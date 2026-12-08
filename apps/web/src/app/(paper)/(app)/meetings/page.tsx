import type { Metadata } from "next";
import { ModuleView } from "@/components/module-view";

export const metadata: Metadata = { title: "Meetings" };

export default function MeetingsPage() {
  return <ModuleView slug="meetings" />;
}
