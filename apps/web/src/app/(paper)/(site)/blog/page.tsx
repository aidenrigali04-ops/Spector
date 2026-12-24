import type { Metadata } from "next";
import { BlogIndex } from "@/components/site/blog/index-page";
import { blogMetadata } from "@/components/site/blog/posts";

export const ensureStatic = "navigation";

export function generateMetadata(): Metadata {
  return blogMetadata();
}

export default function Page() {
  return <BlogIndex />;
}
