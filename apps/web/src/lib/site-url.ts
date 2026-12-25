/**
 * The public site's address, and whether search engines may index it (S1, owner 2026-12-21).
 *
 * Every public URL (canonical links, the sitemap, share images) is built from SPECTOR_SITE_URL, so moving to the real
 * domain is one setting. Until that setting names a real domain, search engines are kept out: no domain has been
 * bought yet, and ranking built on a temporary vercel.app address would be lost in the move.
 */
type Env = Record<string, string | undefined>;

const TEMPORARY_HOSTS = [/\.vercel\.app$/i, /^localhost$/i, /^127\.0\.0\.1$/, /^\[::1\]$/];

function parsed(value: string | undefined): URL | null {
  const v = value?.trim();
  if (!v) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`);
    return url.protocol === "https:" || url.protocol === "http:" ? url : null;
  } catch {
    return null;
  }
}

/** The site's origin: SPECTOR_SITE_URL, else the deployment's production address on Vercel, else this computer. */
export function siteUrl(env: Env = process.env): URL {
  return (
    parsed(env.SPECTOR_SITE_URL) ??
    parsed(env.VERCEL_PROJECT_PRODUCTION_URL) ??
    new URL(`http://localhost:${env.PORT?.trim() || "3000"}`)
  );
}

/** Indexing is allowed only when SPECTOR_SITE_URL is set to a real domain (not vercel.app, not this computer). */
export function searchEnginesAllowed(env: Env = process.env): boolean {
  const url = parsed(env.SPECTOR_SITE_URL);
  return url !== null && !TEMPORARY_HOSTS.some((re) => re.test(url.hostname));
}

/** The public pages a search engine may read, once it may read any. */
export const PUBLIC_PATHS = ["/", "/product/", "/for/", "/features/", "/ai-for-lawyers", "/ai-for-law-firms", "/tools/", "/claim", "/lawyers", "/help/", "/find-a-lawyer/", "/firms", "/blog", "/compare", "/clauses", "/templates/", "/legal-templates/", "/library/", "/llms.txt", "/terms", "/privacy", "/site/"] as const;

/** What every page is made of: its styles and scripts, the logo, and the icon a result shows. A search engine that can't read them sees a bare page. */
export const PAGE_FILES = ["/_next/static/", "/brand/", "/icon.png", "/apple-icon.png"] as const;

/** Where the article library is, its downloads included. */
export const ARTICLE_PATHS: readonly string[] = ["/blog", "/compare", "/clauses", "/templates/", "/library/"];

/**
 * The article library has a lock of its own, so that moving to the real domain doesn't open it to search engines with
 * the rest of the site: the owner doesn't want it crawled yet (2026-12-23). SPECTOR_BLOG_INDEXING=open opens it.
 */
export function articlesIndexed(env: Env = process.env): boolean {
  return searchEnginesAllowed(env) && env.SPECTOR_BLOG_INDEXING?.trim() === "open";
}
