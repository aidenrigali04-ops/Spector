import { moduleMetadata, ModulePage } from "@/components/shell/module-page";

export const metadata = moduleMetadata("/settings");

export default function Page() {
  return <ModulePage href="/settings" />;
}
