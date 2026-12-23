import type { Metadata } from "next";
import { searchEnginesAllowed, siteUrl } from "@/lib/site-url";

/*
 * The blog's posts, newest first. What a post says is a component of its own (see posts/), listed in post-page.tsx;
 * this file holds what the index, search engines and the sitemap need. Facts in a post carry a numbered source.
 */
export interface Post {
  slug: string;
  title: string;
  /** The title with a search in mind; the page itself uses `title`. */
  searchTitle: string;
  description: string;
  /** The sentence under the title. */
  standfirst: string;
  /** ISO date. */
  date: string;
  minutes: number;
  topic: string;
  /** Files in public/site/blog: `<cover>-960|1600|2400.avif` and `<cover>-1600.webp`. */
  cover: string;
  sections: { id: string; title: string }[];
}

export const POSTS: readonly Post[] = [
  {
    slug: "check-ai-citations-before-filing",
    title: "The case that wasn’t there",
    searchTitle: "How to check AI citations before you file",
    description: "What the Mata v. Avianca sanctions order shows about invented cases, and six checks that catch them before your brief is filed.",
    standfirst: "An invented citation looks exactly like a real one. The court in Mata v. Avianca showed how to tell them apart: open the book.",
    date: "2026-12-22",
    minutes: 5,
    topic: "Citations",
    cover: "missing-volume",
    sections: [
      { id: "real-page", title: "A real page in a real book" },
      { id: "asking-again", title: "Asking the chatbot again" },
      { id: "chances", title: "The chances to stop" },
      { id: "six-checks", title: "Six checks, in order" },
      { id: "who-checks", title: "Who has to check" },
      { id: "spector", title: "What Spector does here" },
    ],
  },
];

export const postAt = (slug: string) => POSTS.find((p) => p.slug === slug);
export const postPath = (p: Post) => `/blog/${p.slug}`;
export const postDate = (p: Post) => new Date(`${p.date}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });

const robots = () => (searchEnginesAllowed() ? { index: true, follow: true } : { index: false, follow: false });

export function blogMetadata(): Metadata {
  const title = "Blog: legal research, drafting and AI, with sources";
  const description = "Practical writing for lawyers on research, drafting and using AI with care. Every fact has its source beside it.";
  return {
    metadataBase: siteUrl(),
    title: { absolute: `${title} | Spector` },
    description,
    alternates: { canonical: "/blog" },
    robots: robots(),
    openGraph: { type: "website", siteName: "Spector", title, description, url: "/blog", images: [`/site/og/blog-${POSTS[0]!.slug}.jpg`] },
  };
}

export function postMetadata(p: Post): Metadata {
  const image = `/site/og/blog-${p.slug}.jpg`;
  return {
    metadataBase: siteUrl(),
    title: { absolute: `${p.searchTitle} | Spector` },
    description: p.description,
    alternates: { canonical: postPath(p) },
    robots: robots(),
    openGraph: { type: "article", siteName: "Spector", title: p.title, description: p.description, url: postPath(p), publishedTime: p.date, images: [{ url: image, width: 1200, height: 630, alt: p.title }] },
    twitter: { card: "summary_large_image", title: p.title, description: p.description, images: [image] },
  };
}

export function postJsonLd(p: Post): string {
  const base = siteUrl();
  const at = (path: string) => new URL(path, base).toString();
  const spector = { "@type": "Organization", name: "Spector", url: at("/") };
  return JSON.stringify({
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BlogPosting",
        "@id": `${at(postPath(p))}#post`,
        headline: p.title,
        alternativeHeadline: p.searchTitle,
        description: p.description,
        datePublished: p.date,
        mainEntityOfPage: at(postPath(p)),
        image: at(`/site/og/blog-${p.slug}.jpg`),
        author: spector,
        publisher: spector,
        articleSection: p.topic,
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Spector", item: at("/") },
          { "@type": "ListItem", position: 2, name: "Blog", item: at("/blog") },
          { "@type": "ListItem", position: 3, name: p.title, item: at(postPath(p)) },
        ],
      },
    ],
  });
}
