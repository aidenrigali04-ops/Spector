import { moduleMetadata, ModulePage } from "@/components/shell/module-page";

export const metadata = moduleMetadata("/agents");

export default function Page() {
  return <ModulePage href="/agents" />;
}
