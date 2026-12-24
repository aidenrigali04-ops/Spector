import type { Metadata } from "next";
import { ArticlePage } from "@/components/site/blog/article-page";
import { addressesIn } from "@/components/site/blog/library";
import { articleMetadata } from "@/components/site/blog/seo";

type Props = { params: Promise<{ slug: string }> };

/** Every article is built ahead, so there is no placeholder to show first. */
export const instant = false;
export const ensureStatic = "navigation";

export const generateStaticParams = () => addressesIn("clauses");

export const generateMetadata = async ({ params }: Props): Promise<Metadata> => articleMetadata("clauses", (await params).slug);

export default async function Page({ params }: Props) {
  return <ArticlePage section="clauses" slug={(await params).slug} />;
}
