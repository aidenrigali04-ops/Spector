import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { NO_PAGE } from "@/components/site/site-pages";
import { findShelf, openLibrary, TEMPLATES } from "@/components/site/templates/catalog";
import { SHELVES } from "@/components/site/templates/library";
import { LibraryPage } from "@/components/site/templates/library-page";
import { shelfMetadata, templateMetadata } from "@/components/site/templates/meta";
import { TemplatePage } from "@/components/site/templates/template-page";

type Props = PageProps<"/legal-templates/[slug]">;

/** Every one of these is built ahead, whole, so a link here has nothing to wait for behind a placeholder. A template
 * whose day hasn't come is built as "not found", and becomes a page on the day (lib/release.ts). */
export const instant = false;
export const ensureStatic = "navigation";

export const generateStaticParams = () => [...SHELVES, ...TEMPLATES].map(({ slug }) => ({ slug }));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const library = await openLibrary();
  const template = library.find(slug);
  const shelf = findShelf(slug);
  return template ? templateMetadata(template) : shelf ? shelfMetadata(library, shelf) : NO_PAGE;
}

/** One legal template to fill in here, or one kind of them (S18). */
export default async function Page({ params }: Props) {
  const { slug } = await params;
  const template = (await openLibrary()).find(slug);
  if (template) return <TemplatePage template={template} />;
  const shelf = findShelf(slug);
  if (!shelf) notFound();
  return <LibraryPage shelf={shelf} />;
}
