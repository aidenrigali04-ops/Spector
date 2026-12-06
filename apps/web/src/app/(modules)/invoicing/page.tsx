import { moduleMetadata, ModulePage } from "@/components/shell/module-page";

export const metadata = moduleMetadata("/invoicing");

export default function Page() {
  return <ModulePage href="/invoicing" />;
}
