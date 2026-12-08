import { connection } from "next/server";
import { notFound } from "next/navigation";
import { publicRecord } from "@/lib/check-record";
import { storeForAccess } from "@/lib/check-access";
import { checkAccess, storeViewer } from "@/lib/check-viewer";
import { navFeatures } from "@/lib/checks-server";
import { CheckWorkspace } from "./check-workspace";
import { MemberProvider } from "./member";
import { signUpOn } from "./signed-in";

type Env = Record<string, string | undefined>;

/**
 * `/checks/<id>` (server, request-time): who is asking (with the firm database on: a member, or a visitor
 * by their visitor cookie), then the check's record as they may see it, then the workspace following its
 * run. Not found when there is no store, no such check, or it is someone else's: they read the same. A
 * visitor with no cookie yet has no checks, so every id is not found before any lookup.
 */
export async function CheckScreen({
  params,
  env = process.env,
}: {
  params: Promise<{ id: string }>;
  env?: Env;
}) {
  await connection();
  const access = await checkAccess(env);
  const viewer = storeViewer(access);
  if (viewer === null) notFound();
  const { id } = await params;
  const record = await (await storeForAccess(env, access))?.get(id, viewer);
  if (!record) notFound();
  const workspace = (
    <CheckWorkspace runId={id} initial={publicRecord(record, viewer)} nav={navFeatures(env)} />
  );
  if (access.kind === "open") return workspace;
  const member =
    access.kind === "member"
      ? { name: access.member.name, role: access.member.role, firmName: access.member.firmName }
      : null;
  return (
    <MemberProvider member={member} signUp={signUpOn(env)}>
      {workspace}
    </MemberProvider>
  );
}
