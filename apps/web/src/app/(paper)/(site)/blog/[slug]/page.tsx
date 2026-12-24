import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PostPage } from "@/components/site/blog/post-page";
import { postAt, postMetadata, POSTS } from "@/components/site/blog/posts";
import { NO_PAGE } from "@/components/site/site-pages";

type Props = { params: Promise<{ slug: string }> };

/** Every post is built ahead, whole, so a link here has nothing to wait for behind a placeholder. */
export const instant = false;
export const ensureStatic = "navigation";

export const generateStaticParams = () => POSTS.map(({ slug }) => ({ slug }));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const post = postAt((await params).slug);
  return post ? postMetadata(post) : NO_PAGE;
}

export default async function Page({ params }: Props) {
  const post = postAt((await params).slug);
  if (!post) notFound();
  return <PostPage post={post} />;
}
