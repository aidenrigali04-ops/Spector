import { checksEnabled } from "@/lib/checks-server";
import { ConnectorEnv } from "@/lib/env";

type Env = Record<string, string | undefined>;

/** A demo link works for this many days from the moment it is made. */
export const DEMO_DAYS = 7;

/** The connector answers only with its own flag on and checks on (so, in production, the durable run counter). */
export function connectorOn(env: Env): boolean {
  return ConnectorEnv.parse(env).SPECTOR_CONNECTOR === "true" && checksEnabled(env);
}

export interface ConnectorSettings {
  demoDailyRuns: number;
  waitSeconds: number;
}

export function connectorSettings(env: Env): ConnectorSettings {
  const parsed = ConnectorEnv.parse(env);
  return { demoDailyRuns: parsed.SPECTOR_CONNECTOR_DEMO_DAILY_RUNS, waitSeconds: parsed.SPECTOR_CONNECTOR_WAIT_SECONDS };
}
