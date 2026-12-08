import type { Metadata } from "next";
import { ModuleView } from "@/components/module-view";

export const metadata: Metadata = { title: "Messages" };

export default function MessagesPage() {
  return <ModuleView slug="messages" />;
}
