import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PostPage } from "@/components/site/blog/post-page";
import { postAt, postMetadata, POSTS } from "@/components/site/blog/posts";

type Props = { params: Promise<{ slug: string }> };

export const generateStaticParams = () => POSTS.map(({ slug }) => ({ slug }));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const post = postAt((await params).slug);
  return post ? postMetadata(post) : {};
}

export default async function Page({ params }: Props) {
  const post = postAt((await params).slug);
  if (!post) notFound();
  return <PostPage post={post} />;
}
