import type { NextConfig } from "next";
import { withWorkflow } from "workflow/next";
import { localWorldEnv } from "./src/lib/local-world";

// Run data lives in .spector-data/workflow, not withWorkflow's default .next/workflow-data, which
// `next build` wipes. Assigned before withWorkflow reads it; a deployment or a chosen world is left alone.
Object.assign(process.env, localWorldEnv(process.env, process.cwd()));

const nextConfig: NextConfig = {
  cacheComponents: true,
  // End-to-end tests run their own dev server beside yours, in their own build folder.
  ...(process.env.SPECTOR_NEXT_DIST_DIR ? { distDir: process.env.SPECTOR_NEXT_DIST_DIR } : {}),
  // No idle badge: bottom left it covers the account menu, bottom right the primary button of every
  // side sheet. Compile errors, runtime errors and issues still show theirs.
  devIndicators: false,
  partialPrefetching: true,
  // One interface (owner, 2026-12-07): the chat screens' duplicate modules and the old settings address
  // lead to the shell's own pages.
  async redirects() {
    return [
      { source: "/documents", destination: "/docs", permanent: false },
      { source: "/invoicing", destination: "/invoices", permanent: false },
      { source: "/email", destination: "/messages", permanent: false },
      { source: "/preferences", destination: "/settings/answers", permanent: false },
      // The old New matter page: matters are made from the list's Create matter.
      { source: "/matters/new", destination: "/matters", permanent: false },
    ];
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
