import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  // End-to-end tests run their own dev server beside yours, in their own build folder.
  ...(process.env.SPECTER_NEXT_DIST_DIR ? { distDir: process.env.SPECTER_NEXT_DIST_DIR } : {}),
  // The default bottom-left badge covers the account menu at the foot of the rail.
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

export default nextConfig;
