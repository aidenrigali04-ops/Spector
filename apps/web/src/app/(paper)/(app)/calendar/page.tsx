import type { Metadata } from "next";
import { ModuleView } from "@/components/module-view";

export const metadata: Metadata = { title: "Calendar" };

export default function CalendarPage() {
  return <ModuleView slug="calendar" />;
}
