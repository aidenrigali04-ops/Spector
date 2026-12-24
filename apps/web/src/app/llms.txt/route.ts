import { AI_PAGES, AI_SLUGS } from "@/components/site/ai/pages";
import { openArticles } from "@/components/site/blog/library";
import { SECTIONS, type Section } from "@/components/site/blog/sections";
import { ARTICLES as HELP } from "@/components/site/help/articles";
import { helpPath } from "@/components/site/help/cards";
import { PRODUCT_PAGES, PRODUCT_SLUGS } from "@/components/site/product/pages";
import { TOOL_LIST } from "@/components/site/tools/tools";
import { articlesIndexed, searchEnginesAllowed, siteUrl } from "@/lib/site-url";

/** The site as a plain list, for AI assistants that look for one (llmstxt.org). Closed until there's a real domain; the articles join it once they're open. */
export async function GET() {
  if (!searchEnginesAllowed()) return new Response("Not found", { status: 404 });
  const base = siteUrl();
  const line = (name: string, path: string, description: string) => `- [${name}](${new URL(path, base)}): ${description}`;
  const pages = [
    `## Legal AI\n\n${AI_SLUGS.map((s) => line(AI_PAGES[s].keyword, AI_PAGES[s].path, AI_PAGES[s].description)).join("\n")}`,
    `## Free tools\n\n${TOOL_LIST.map((t) => line(t.name, t.path, t.description)).join("\n")}`,
    `## Product\n\n${PRODUCT_SLUGS.map((s) => line(PRODUCT_PAGES[s].name, PRODUCT_PAGES[s].path, PRODUCT_PAGES[s].description)).join("\n")}`,
    `## Help\n\n${HELP.map((a) => line(`How to ${a.ask}`, helpPath(a.slug), a.short)).join("\n")}`,
  ];
  const articles = await openArticles();
  const list = (articlesIndexed() ? (Object.keys(SECTIONS) as Section[]) : []).flatMap((s) => (articles.in(s).length ? [`## ${SECTIONS[s].name}\n\n${articles.in(s).map((a) => line(a.title, a.path, a.description)).join("\n")}`] : []));
  const about = "> Spector is the AI workspace for lawyers: clients, matters, documents, signing, deadlines and billing, with every citation checked before filing.";
  return new Response(["# Spector", about, ...pages, ...list].join("\n\n") + "\n", { headers: { "content-type": "text/plain; charset=utf-8" } });
}
