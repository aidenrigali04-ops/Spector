import { moduleMetadata, ModulePage } from "@/components/shell/module-page";

export const metadata = moduleMetadata("/review-tables");

export default function Page() {
  return <ModulePage href="/review-tables" />;
}
