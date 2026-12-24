import type { Metadata } from "next";
import { productMetadata } from "@/components/site/product/pages";
import { DocsPage } from "@/components/site/product/docs";

export function generateMetadata(): Metadata {
  return productMetadata("docs");
}

export default function Page() {
  return <DocsPage />;
}
