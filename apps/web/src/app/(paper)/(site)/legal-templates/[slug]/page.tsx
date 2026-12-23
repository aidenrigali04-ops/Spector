import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { findShelf, findTemplate, TEMPLATES } from "@/components/site/templates/catalog";
import { SHELVES } from "@/components/site/templates/library";
import { LibraryPage } from "@/components/site/templates/library-page";
import { shelfMetadata, templateMetadata } from "@/components/site/templates/meta";
import { TemplatePage } from "@/components/site/templates/template-page";

type Props = PageProps<"/legal-templates/[slug]">;

/** Every one of these is built ahead, whole, so a link here has nothing to wait for behind a placeholder. */
export const instant = false;

export const generateStaticParams = () => [...SHELVES, ...TEMPLATES].map(({ slug }) => ({ slug }));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const template = findTemplate(slug);
  const shelf = findShelf(slug);
  return template ? templateMetadata(template) : shelf ? shelfMetadata(shelf) : {};
}

/** One legal template to fill in here, or one kind of them (S18). */
export default async function Page({ params }: Props) {
  const { slug } = await params;
  const template = findTemplate(slug);
  if (template) return <TemplatePage template={template} />;
  const shelf = findShelf(slug);
  if (!shelf) notFound();
  return <LibraryPage shelf={shelf} />;
}
