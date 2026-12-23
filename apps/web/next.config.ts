import type { NextConfig } from "next";
import { withWorkflow } from "workflow/next";
import { BUILD_MIGRATIONS_ENV, findMigrationsDir, migrationVersions } from "./src/deploy/migrations";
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
  // The library is read from Markdown. Its pages are built ahead; the sitemap and llms.txt read it when asked.
  outputFileTracingIncludes: { "/sitemap.xml": ["./content/library/**/*.md"], "/llms.txt": ["./content/library/**/*.md"], "/library/[[]file[]]": ["./content/library/**/*"], "/{blog,compare,clauses,templates}/**": ["./content/library/**/*.md"] },
  async redirects() {
    return REDIRECTS;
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
