import { moduleMetadata, ModulePage } from "@/components/shell/module-page";

export const metadata = moduleMetadata("/email");

export default function Page() {
  return <ModulePage href="/email" />;
}
