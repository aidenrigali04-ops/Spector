import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FIND_AREAS, findArea } from "@/components/site/find/areas";
import { FindPage } from "@/components/site/find/find";
import { findMetadata } from "@/components/site/find/meta";
import { NO_PAGE } from "@/components/site/site-pages";

type Props = PageProps<"/find-a-lawyer/[area]">;

/** Every one of these is built ahead, whole, so a link here has nothing to wait for behind a placeholder. */
export const instant = false;

export const generateStaticParams = () => FIND_AREAS.map((a) => ({ area: a.slug }));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const area = findArea((await params).area);
  return area ? findMetadata(area) : NO_PAGE;
}

/** One kind of lawyer, for someone who has never hired one (S17). */
export default async function Page({ params }: Props) {
  const area = findArea((await params).area);
  if (!area) notFound();
  return <FindPage area={area} />;
}
