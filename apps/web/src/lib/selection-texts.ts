import "server-only";
import { getClOpinionText } from "@spector/sources";
import { storeForAccess } from "./check-access";
import { readRunEvents } from "./check-history";
import { checkAccess, storeViewer } from "./check-viewer";
import { liveSourceDeps } from "./checks-deps";

type Env = Record<string, string | undefined>;

/**
 * A check run's stored events, only when the signed-in viewer may see that check (the same store and
 * viewer-scoped read as the check page); null otherwise or when its log is gone.
 */
export async function readableRunEvents(
  runId: string,
  env: Env = process.env,
): Promise<unknown[] | null> {
  const access = await checkAccess(env);
  const viewer = storeViewer(access);
  if (viewer === null) return null;
  const record = await (await storeForAccess(env, access))?.get(runId, viewer);
  if (!record) return null;
  return readRunEvents(runId);
}

/** A CourtListener opinion's full text (cached when the treatment check read it), or null. */
export async function opinionText(
  clusterId: number,
  env: Env = process.env,
): Promise<string | null> {
  const text = await getClOpinionText(clusterId, liveSourceDeps(env));
  return text.ok ? text.value.text : null;
}
