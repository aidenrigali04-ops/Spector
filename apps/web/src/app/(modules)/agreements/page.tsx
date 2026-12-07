import { moduleMetadata, ModulePage } from "@/components/shell/module-page";

export const metadata = moduleMetadata("/agreements");

export default function Page() {
  return <ModulePage href="/agreements" />;
}
