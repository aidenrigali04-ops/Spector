import type { ReactNode } from "react";
import { foundationOn, requireMember } from "@/lib/member";
import { MemberProvider } from "./member-block";

/**
 * With the local firm database on, a page in the frame is for signed-in members only (anyone else goes
 * to /sign-in), and the sidebar's foot shows who they are. Request-time: render it inside Suspense.
 */
export async function SignedIn({ env = process.env, children }: { env?: Record<string, string | undefined>; children: ReactNode }) {
  if (!foundationOn(env)) return <>{children}</>;
  const { name, role, firmName } = await requireMember();
  return <MemberProvider member={{ name, role, firmName }}>{children}</MemberProvider>;
}
