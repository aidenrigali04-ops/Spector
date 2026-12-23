import { articles, openSections } from "@/components/site/blog/library";
import { SECTIONS } from "@/components/site/blog/sections";
import { searchEnginesAllowed, siteUrl } from "@/lib/site-url";

/** The library as a plain list, for AI assistants that look for one (llmstxt.org). Closed until there's a real domain. */
export function GET() {
  if (!searchEnginesAllowed()) return new Response("Not found", { status: 404 });
  const base = siteUrl();
  const list = openSections().map((s) => `## ${SECTIONS[s].name}\n\n${articles(s).map((a) => `- [${a.title}](${new URL(a.path, base)}): ${a.description}`).join("\n")}`);
  const about = "> Spector is the AI workspace for lawyers: clients, matters, documents, signing, deadlines and billing, with every citation checked before filing.";
  return new Response(["# Spector", about, ...list].join("\n\n") + "\n", { headers: { "content-type": "text/plain; charset=utf-8" } });
}
