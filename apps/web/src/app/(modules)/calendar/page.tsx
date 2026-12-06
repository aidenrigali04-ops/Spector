import { moduleMetadata, ModulePage } from "@/components/shell/module-page";

export const metadata = moduleMetadata("/calendar");

export default function Page() {
  return <ModulePage href="/calendar" />;
}
