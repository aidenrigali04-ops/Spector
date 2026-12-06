import { moduleMetadata, ModulePage } from "@/components/shell/module-page";

export const metadata = moduleMetadata("/coverage");

export default function Page() {
  return <ModulePage href="/coverage" />;
}
