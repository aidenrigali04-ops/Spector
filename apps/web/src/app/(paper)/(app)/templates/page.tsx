import { moduleMetadata, ModulePage } from "@/components/shell/module-page";

export const metadata = moduleMetadata("/templates");

export default function Page() {
  return <ModulePage href="/templates" />;
}
