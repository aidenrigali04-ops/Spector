import { moduleMetadata, ModulePage } from "@/components/shell/module-page";

export const metadata = moduleMetadata("/meetings");

export default function Page() {
  return <ModulePage href="/meetings" />;
}
