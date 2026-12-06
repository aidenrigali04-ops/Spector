import { connection } from "next/server";
import { notFound } from "next/navigation";
import { checkStoreFromEnv } from "@/lib/check-store";
import { navFeatures } from "@/lib/checks-server";
import { CheckWorkspace } from "./check-workspace";
import { SignedIn } from "./signed-in";

type Env = Record<string, string | undefined>;

/**
 * `/checks/<id>` (server, request-time): the check's stored record, then the workspace following its run.
 * Not found when there is no store or the store doesn't have it: checks are kept on the computer that ran them.
 */
export async function CheckScreen({ params, env = process.env }: { params: Promise<{ id: string }>; env?: Env }) {
  await connection();
  const { id } = await params;
  const record = await checkStoreFromEnv(env)?.get(id);
  if (!record) notFound();
  return (
    <SignedIn env={env}>
      <CheckWorkspace runId={id} initial={record} nav={navFeatures(env)} />
    </SignedIn>
  );
}
