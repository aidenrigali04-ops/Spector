import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  // End-to-end tests run their own dev server beside yours, in their own build folder.
  ...(process.env.SPECTER_NEXT_DIST_DIR ? { distDir: process.env.SPECTER_NEXT_DIST_DIR } : {}),
  // No idle badge: bottom left it covers the account menu, bottom right the primary button of every
  // side sheet. Compile errors, runtime errors and issues still show theirs.
  devIndicators: false,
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

export default nextConfig;
