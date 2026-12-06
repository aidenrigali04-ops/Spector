import { moduleMetadata, ModulePage } from "@/components/shell/module-page";

export const metadata = moduleMetadata("/matters");

export default function Page() {
  return <ModulePage href="/matters" />;
}
