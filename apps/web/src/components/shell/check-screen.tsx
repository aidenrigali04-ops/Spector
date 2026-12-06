import { connection } from "next/server";
import { notFound } from "next/navigation";
import { publicRecord } from "@/lib/check-record";
import { checkStoreFromEnv } from "@/lib/check-store";
import { viewerOf } from "@/lib/check-viewer";
import { navFeatures } from "@/lib/checks-server";
import { foundationOn, requireMember } from "@/lib/member";
import { CheckWorkspace } from "./check-workspace";
import { MemberProvider } from "./member-block";

type Env = Record<string, string | undefined>;

/**
 * `/checks/<id>` (server, request-time): sign-in first (with the firm database on), then the check's
 * record as this member may see it, then the workspace following its run. Not found when there is no
 * store, no such check, or it is another member's: the three read the same, and someone signed out goes
 * to sign-in before any lookup, so they can't tell an existing id from a missing one.
 */
export async function CheckScreen({ params, env = process.env }: { params: Promise<{ id: string }>; env?: Env }) {
  await connection();
  const member = foundationOn(env) ? await requireMember() : null;
  const { id } = await params;
  const record = await checkStoreFromEnv(env)?.get(id, member ? viewerOf(member) : undefined);
  if (!record) notFound();
  const workspace = <CheckWorkspace runId={id} initial={publicRecord(record)} nav={navFeatures(env)} />;
  if (!member) return workspace;
  const { name, role, firmName } = member;
  return <MemberProvider member={{ name, role, firmName }}>{workspace}</MemberProvider>;
}
