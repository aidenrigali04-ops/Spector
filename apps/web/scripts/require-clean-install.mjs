// Runs before `next build` (see package.json). On Vercel the web service's installCommand (root vercel.json)
// deletes node_modules, installs from the frozen lockfile and then writes the marker file checked here. If the
// marker is missing the clean install did not run (for example the project's Root Directory still points at
// apps/web, so vercel.json was never read, and a restored node_modules cache would be used): fail the build
// instead of shipping it. Outside Vercel (local, GitHub Actions) nothing is checked.
import { existsSync } from "node:fs";

export const MARKER = new URL("../.clean-install-ok", import.meta.url);

if (process.env.VERCEL && !existsSync(MARKER)) {
  console.error(
    [
      "",
      "Build stopped: the clean install did not run.",
      "Expected apps/web/.clean-install-ok, which the web service's installCommand in the root vercel.json writes after",
      "`pnpm install --frozen-lockfile`. Check that the project's Root Directory is the repository root and that no",
      "Install Command override is set in the project settings (see the README, Deploys).",
      "",
    ].join("\n"),
  );
  process.exit(1);
}
