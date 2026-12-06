import { moduleMetadata, ModulePage } from "@/components/shell/module-page";

export const metadata = moduleMetadata("/messages");

export default function Page() {
  return <ModulePage href="/messages" />;
}
