import { findShelf, TEMPLATES } from "@/components/site/templates/catalog";
import { firstPage, FULL } from "@/components/site/templates/first-pages";
import { SHELVES } from "@/components/site/templates/library";

/** The first pages of one shelf's templates, made ahead: the library draws them when someone points at a name. */
export const generateStaticParams = () => SHELVES.map((s) => ({ shelf: s.slug }));

export async function GET(_: Request, { params }: RouteContext<"/legal-templates/pages/[shelf]">) {
  const shelf = findShelf((await params).shelf);
  if (!shelf) return new Response(null, { status: 404 });
  return Response.json(Object.fromEntries(TEMPLATES.filter((t) => t.shelf === shelf).map((t) => [t.slug, firstPage(t, FULL)])));
}
