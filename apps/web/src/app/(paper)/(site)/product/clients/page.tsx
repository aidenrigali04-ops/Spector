import type { Metadata } from "next";
import { productMetadata } from "@/components/site/product/pages";
import { ClientsPage } from "@/components/site/product/clients";

export function generateMetadata(): Metadata {
  return productMetadata("clients");
}

export default function Page() {
  return <ClientsPage />;
}
