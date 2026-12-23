import type { Metadata } from "next";
import { ArticlePage } from "@/components/site/blog/article-page";
import { addressesIn, articleAt } from "@/components/site/blog/library";
import { articleMetadata } from "@/components/site/blog/seo";

type Props = { params: Promise<{ slug: string }> };

/** Every article is built ahead, so there is no placeholder to show first. */
export const instant = false;

export const generateStaticParams = () => addressesIn("templates");

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const article = articleAt("templates", (await params).slug);
  return article ? articleMetadata(article) : {};
}

export default async function Page({ params }: Props) {
  return <ArticlePage section="templates" slug={(await params).slug} />;
}
