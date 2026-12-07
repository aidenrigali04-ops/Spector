import type { NextConfig } from "next";
import { withWorkflow } from "workflow/next";
import { localWorldEnv } from "./src/lib/local-world";

// Run data lives in .spector-data/workflow, not withWorkflow's default .next/workflow-data, which
// `next build` wipes. Assigned before withWorkflow reads it; a deployment or a chosen world is left alone.
Object.assign(process.env, localWorldEnv(process.env, process.cwd()));

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // The dev badge sits bottom-right: bottom-left is the sidebar's account row.
  devIndicators: { position: "bottom-right" },
  partialPrefetching: true,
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
