import type { Metadata } from "next";
import { productMetadata } from "@/components/site/product/pages";
import { VerifyPage } from "@/components/site/product/verify";

export function generateMetadata(): Metadata {
  return productMetadata("verify");
}

export default function Page() {
  return <VerifyPage />;
}
