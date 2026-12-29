import "server-only";
import { endConnection, pipesFromEnv, PipesError, type Member } from "./pipes";
import { PIPES_PROVIDERS, type ConnectableTool } from "./settings";

/**
 * Ends every connection of someone who has left the firm, so WorkOS deletes their tools' keys. Tools turned off since
 * count too. A connection is only ever used for a signed-in member of its firm, so one this couldn't end is no longer
 * used either: it's logged, not shown to whoever removed them.
 */
export async function endAllConnections(member: Member): Promise<void> {
  const deps = pipesFromEnv();
  if (!deps.apiKey) return;
  for (const tool of Object.keys(PIPES_PROVIDERS) as ConnectableTool[]) {
    try {
      await endConnection(deps, member, tool).catch(() => endConnection(deps, member, tool));
    } catch (err) {
      console.error(`[spector] Could not end a former member's ${tool} connection`, err instanceof PipesError ? err.message : "error");
    }
  }
}
