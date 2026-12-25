import { isOut, release, type Release } from "@/lib/release";
import { CLAUSES } from "./clauses";
import { head, pageCount, resolve, sheet, withClauses, type Head, type Sheet, type Values } from "./format";
import { SHELVES, type Shelf } from "./library";
import { RELEASES } from "./releases";

/* The library as the site's pages use it. Server only by habit: a page hands the browser one template, never them all. */

export interface Template extends Head {
  shelf: Shelf;
  source: string;
}

/** Every one there is, out or not. What a visitor may open is `openLibrary`'s. */
export const TEMPLATES: Template[] = SHELVES.flatMap((shelf) => shelf.groups.flatMap((g) => g.texts.map((source) => ({ ...head(source), shelf, source }))));
const BY_SLUG = new Map(TEMPLATES.map((t) => [t.slug, t]));

export const findTemplate = (slug: string) => BY_SLUG.get(slug);
export const findShelf = (slug: string) => SHELVES.find((s) => s.slug === slug);
export const templatePath = (t: { slug: string }): `/${string}` => `/legal-templates/${t.slug}`;

/** The library as a visitor finds it: a template whose day hasn't come isn't on its shelf (releases.ts). */
export interface Library {
  all: Template[];
  on: (shelf: Shelf) => Template[];
  find: (slug: string) => Template | undefined;
}
export function libraryOn(r: Release): Library {
  const all = r.early ? TEMPLATES : TEMPLATES.filter((t) => isOut(RELEASES.get(t.slug), r));
  const slugs = new Set(all.map((t) => t.slug));
  return { all, on: (shelf) => all.filter((t) => t.shelf === shelf), find: (slug) => (slugs.has(slug) ? findTemplate(slug) : undefined) };
}
export const openLibrary = async () => libraryOn(await release());

/** Its blanks and words, with the shared clauses put in. */
export const textOf = (t: Template) => withClauses(t.source, CLAUSES);
export function sheetOf(t: Template): Sheet {
  const { fields, words } = textOf(t);
  return sheet(t.name, t.kind, fields, words);
}

/** Every blank filled with its example. */
export const exampleOf = (s: Sheet): Values => Object.fromEntries(s.fields.map((f) => [f.id, f.kind === "blank" ? f.example : f.standard]));

/** Whether two or more people sign it with an ordinary signature, so Spector can send it to them. */
export const signable = (t: Template, s: Sheet) => t.kind === "contract" && new Set(s.blocks.filter((b) => b.k === "sign").map((b) => b.role)).size > 1 && !s.blocks.some((b) => b.k === "witness" || b.k === "notary");

const counted = new Map<string, number>();
/** About how many pages it prints on, filled in. */
export function pagesOf(t: Template): number {
  const known = counted.get(t.slug);
  if (known) return known;
  const s = sheetOf(t);
  const n = pageCount(resolve(s, exampleOf(s)));
  counted.set(t.slug, n);
  return n;
}

/** Its full name in two voices: the words the page sets in italics are between stars. */
export const titleParts = (title: string): { text: string; italic: boolean }[] =>
  title.split("*").flatMap((text, i) => (text ? [{ text, italic: i % 2 === 1 }] : []));
