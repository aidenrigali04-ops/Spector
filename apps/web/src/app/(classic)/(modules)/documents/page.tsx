import { moduleMetadata, ModulePage } from "@/components/shell/module-page";

export const metadata = moduleMetadata("/documents");

export default function Page() {
  return <ModulePage href="/documents" />;
}
