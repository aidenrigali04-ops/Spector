import { moduleMetadata, ModulePage } from "@/components/shell/module-page";

export const metadata = moduleMetadata("/clients");

export default function Page() {
  return <ModulePage href="/clients" />;
}
