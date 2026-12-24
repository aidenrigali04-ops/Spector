import type { Metadata } from "next";
import { ARTICLES } from "@/components/site/help/articles";
import { HelpArticlePage } from "@/components/site/help/article-page";
import { helpMetadata } from "@/components/site/help/seo";

type Props = { params: Promise<{ slug: string }> };

/** Every answer is built ahead, whole. */
export const instant = false;
export const ensureStatic = "navigation";

export const generateStaticParams = () => ARTICLES.map(({ slug }) => ({ slug }));

export const generateMetadata = async ({ params }: Props): Promise<Metadata> => helpMetadata((await params).slug);

export default async function Page({ params }: Props) {
  return <HelpArticlePage slug={(await params).slug} />;
}
