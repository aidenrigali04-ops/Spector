import type { Metadata } from "next";
import { HubPage } from "@/components/site/blog/hub-page";
import { hubMetadata } from "@/components/site/blog/seo";

export const ensureStatic = "navigation";

export const generateMetadata = (): Promise<Metadata> => hubMetadata("templates");

export default function Page() {
  return <HubPage section="templates" />;
}
