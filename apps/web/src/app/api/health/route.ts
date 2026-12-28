import { connection } from "next/server";
import { AUDITOR_ENV_KEYS } from "@spector/brain";
import { builtMigrations } from "@/deploy/migrations";
import { firmDbFromEnv } from "@/lib/db";
import { missingProductionEnv, serverEnv } from "@/lib/env";
import { sourceCacheQueryable } from "@/lib/shared-stores";
import { diskReport } from "@/server/disk-state";
import { schemaReport } from "@/server/schema-state";

type ServiceState = "ok" | "unreachable" | "not_configured";

async function verifyService(url: string | undefined): Promise<ServiceState> {
  if (!url) return "not_configured";
  try {
    const res = await fetch(`${url.replace(/\/+$/, "")}/health`, {
      signal: AbortSignal.timeout(5000),
      cache: "no-store",
    });
    return res.ok ? "ok" : "unreachable";
  } catch {
    return "unreachable";
  }
}

/**
 * Liveness + configuration check. Reports which pieces are configured, never secret values and
 * never provider names. In production it reports only overall status and whether the database has every migration
 * this build expects (`schema`: after a merge, "current" once its migrations are pushed), and whether the database's
 * disk is filling (`disk`: "high" at 80% of SPECTOR_DB_DISK_GB, which degrades the status; "unknown" does not).
 * Byte counts are never in the production answer.
 */
export async function GET() {
  await connection();
  const env = serverEnv();
  const [verify, schema, disk] = await Promise.all([
    verifyService(env.SPECTOR_VERIFY_URL),
    schemaReport(firmDbFromEnv(), builtMigrations()),
    diskReport(sourceCacheQueryable(), env.SPECTOR_DB_DISK_GB),
  ]);
  const missing = missingProductionEnv(env);
  const schemaOk = schema.state === "current" || schema.state === "not_configured";
  const status = missing.length === 0 && verify !== "unreachable" && schemaOk && disk.state !== "high" ? "ok" : "degraded";

  if (env.SPECTOR_ENV === "production") {
    return Response.json({ status, schema: schema.state, disk: disk.state }, { status: status === "ok" ? 200 : 503 });
  }

  return Response.json({
    status,
    environment: env.SPECTOR_ENV,
    schema: schema.state,
    pendingMigrations: schema.pending,
    disk: disk.state,
    diskUsedBytes: disk.usedBytes,
    diskLimitBytes: disk.limitBytes,
    services: { verify },
    configured: {
      database: Boolean(env.NEXT_PUBLIC_SUPABASE_URL && env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY),
      reasoningModels: Boolean(env.ANTHROPIC_API_KEY),
      auditorModel: Boolean(env.ANTHROPIC_API_KEY) && AUDITOR_ENV_KEYS.every((k) => Boolean(env[k as keyof typeof env])),
      caseLaw: Boolean(env.COURTLISTENER_API_TOKEN),
    },
  });
}
