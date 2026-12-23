import type { Metadata } from "next";
import { MessagesPage } from "@/components/site/product/messages";
import { productMetadata } from "@/components/site/product/pages";

export function generateMetadata(): Metadata {
  return productMetadata("messages");
}

export default function Page() {
  return <MessagesPage />;
}
