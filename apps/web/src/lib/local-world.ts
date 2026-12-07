import { join } from "node:path";

/**
 * Where the Workflow SDK's local world keeps runs. `withWorkflow` defaults it to `.next/workflow-data`,
 * which `next build` wipes, so history would vanish on every build. Outside a Vercel deployment, and
 * unless a world was chosen, it goes to `<cwd>/.spector-data/workflow` instead. `next.config.ts` assigns
 * this to `process.env` before calling `withWorkflow`. Not server-only: next.config imports it.
 */
export function localWorldEnv(env: Record<string, string | undefined>, cwd: string): Record<string, string> {
  if (env.VERCEL || env.VERCEL_DEPLOYMENT_ID || env.WORKFLOW_TARGET_WORLD) return {};
  return { WORKFLOW_TARGET_WORLD: "local", WORKFLOW_LOCAL_DATA_DIR: join(cwd, ".spector-data", "workflow") };
}
