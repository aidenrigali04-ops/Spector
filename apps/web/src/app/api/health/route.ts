import { connection } from "next/server";
import { AUDITOR_ENV_KEYS } from "@spector/brain";
import { missingProductionEnv, serverEnv } from "@/lib/env";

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
 * never provider names. In production it reports only overall status.
 */
export async function GET() {
  await connection();
  const env = serverEnv();
  const verify = await verifyService(env.SPECTOR_VERIFY_URL);
  const missing = missingProductionEnv(env);
  const status = missing.length === 0 && verify !== "unreachable" ? "ok" : "degraded";

  if (env.SPECTOR_ENV === "production") {
    return Response.json({ status }, { status: status === "ok" ? 200 : 503 });
  }

  return Response.json({
    status,
    environment: env.SPECTOR_ENV,
    services: { verify },
    configured: {
      database: Boolean(env.NEXT_PUBLIC_SUPABASE_URL && env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY),
      reasoningModels: Boolean(env.ANTHROPIC_API_KEY),
      auditorModel: Boolean(env.ANTHROPIC_API_KEY) && AUDITOR_ENV_KEYS.every((k) => Boolean(env[k as keyof typeof env])),
      caseLaw: Boolean(env.COURTLISTENER_API_TOKEN),
    },
  });
}
