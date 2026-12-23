import type { Metadata } from "next";
import { productMetadata } from "@/components/site/product/pages";
import { InvoicesPage } from "@/components/site/product/invoices";

export function generateMetadata(): Metadata {
  return productMetadata("invoices");
}

export default function Page() {
  return <InvoicesPage />;
}
