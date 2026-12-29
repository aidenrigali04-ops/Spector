import type { NextConfig } from "next";
import { withWorkflow } from "workflow/next";
import { BUILD_MIGRATIONS_ENV, findMigrationsDir, migrationVersions } from "./src/deploy/migrations";
import { PICTURE_HEADERS } from "./src/deploy/picture-headers";
import { REDIRECTS } from "./src/deploy/redirects";
import { localWorldEnv } from "./src/lib/local-world";

// Run data lives in .spector-data/workflow, not withWorkflow's default .next/workflow-data, which
// `next build` wipes. Assigned before withWorkflow reads it; a deployment or a chosen world is left alone.
Object.assign(process.env, localWorldEnv(process.env, process.cwd()));

const nextConfig: NextConfig = {
  cacheComponents: true,
  // The migrations this build expects, so /api/health can say whether the database has them all. A build that can't
  // find supabase/migrations fails here rather than ship a check that always passes.
  env: { [BUILD_MIGRATIONS_ENV]: migrationVersions(findMigrationsDir(process.cwd())).join(",") },
  // End-to-end tests run their own dev server beside yours, in their own build folder.
  ...(process.env.SPECTOR_NEXT_DIST_DIR ? { distDir: process.env.SPECTOR_NEXT_DIST_DIR } : {}),
  // No idle badge: bottom left it covers the account menu, bottom right the primary button of every
  // side sheet. Compile errors, runtime errors and issues still show theirs.
  devIndicators: false,
  partialPrefetching: true,
  // The library is read from Markdown, and a page that names an article is made again when the day turns (lib/release.ts),
  // so each of those needs the files where it runs.
  outputFileTracingIncludes: {
    "/{blog,compare,clauses,templates,features,tools}/**": ["./content/library/**/*.md"],
    "/{blog,compare,clauses,ai-for-lawyers,ai-for-law-firms,sitemap.xml,llms.txt}": ["./content/library/**/*.md"],
    "/library/[[]file[]]": ["./content/library/**/*.md", "./content/downloads/*"],
    // The dictionary the page underlines by, which a proofread goes by too (server/docs/misspelled.ts).
    "/api/docs/[[]id[]]/proofread": ["./public/spelling/en-US.*"],
    "/api/agreements/[[]id[]]/proofread": ["./public/spelling/en-US.*"],
    // Which clients' names are everyday words too, for a question and a draft (server/ai/consent.ts).
    "/api/chats/[[]id[]]/messages": ["./public/spelling/en-US.dic"],
    "/api/checks": ["./public/spelling/en-US.dic"],
    "/mcp/[[]token[]]": ["./public/spelling/en-US.dic"],
  },
  // What the build would pack because a page might open it, and a deployed site never does. On Vercel the pages share one
  // function, so each would carry it. `next/og` draws a share picture with sharp (20 MB) when it's there and with its own
  // small renderer when it isn't. The recorded court files are for development (`fixtureModeEnabled` refuses them in
  // production), and .spector-data is this computer's own.
  outputFileTracingExcludes: {
    "/**": ["../../node_modules/.pnpm/sharp@*/**", "../../node_modules/.pnpm/@img+*/**", "../../packages/evals/fixtures/**", "./.spector-data/**"],
  },
  // An address that matches nothing gets src/app/global-not-found.tsx, one still page, not Next's plain "404".
  experimental: { globalNotFound: true },
  async redirects() {
    return REDIRECTS;
  },
  async headers() {
    return PICTURE_HEADERS;
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

// The Workflow SDK compiles "use workflow" / "use step" and generates its routes under src/app/.well-known/workflow.
export default withWorkflow(nextConfig);
