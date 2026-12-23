import type { Metadata } from "next";
import { ArticlePage } from "@/components/site/blog/article-page";
import { addressesIn, articleAt } from "@/components/site/blog/library";
import { articleMetadata } from "@/components/site/blog/seo";
import { NO_PAGE } from "@/components/site/site-pages";

type Props = { params: Promise<{ slug: string }> };

/** Every article is built ahead, so there is no placeholder to show first. */
export const instant = false;
export const ensureStatic = "navigation";

export const generateStaticParams = () => addressesIn("blog");

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const article = articleAt("blog", (await params).slug);
  return article ? articleMetadata(article) : NO_PAGE;
}

export default async function Page({ params }: Props) {
  return <ArticlePage section="blog" slug={(await params).slug} />;
}
