import { connection } from "next/server";
import { z } from "zod";
import { chatOn } from "@/lib/chat-server";
import { firmDbFromEnv } from "@/lib/db";
import { errorSummary } from "@/lib/error-summary";
import { currentMember } from "@/lib/member";
import { boxDeclined } from "@/server/chat/client-choice";
import { PRIVATE } from "@/server/crm/route-guard";

const About = z.union([
  z.object({ chat: z.uuid() }).strict().transform(({ chat }) => ({ kind: "chat" as const, id: chat })),
  z.object({ matter: z.uuid() }).strict().transform(({ matter }) => ({ kind: "matter" as const, id: matter })),
  z.object({ client: z.uuid() }).strict().transform(({ client }) => ({ kind: "client" as const, id: client })),
]);

const answer = (notice: string | null, status = 200) => Response.json({ notice }, { status, headers: PRIVATE });

/**
 * `GET /api/chats/choice?chat=<id>` (or `matter`, or `client`): `{ notice }`, what the chat box says before anyone types
 * when Spector can't answer there because of the client's choice on AI use; null when it can. A record the member can't
 * open reads as one with nothing to say. Only words for the box: each question is checked again when it's sent.
 */
export async function GET(request: Request): Promise<Response> {
  await connection();
  if (!chatOn(process.env)) return answer(null, 404);
  const about = About.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!about.success) return answer(null, 400);
  const member = await currentMember();
  if (!member) return answer(null, 401);
  try {
    const db = await firmDbFromEnv(process.env);
    return answer(db ? await boxDeclined(db, member, about.data) : null);
  } catch (err) {
    console.error("Reading a client's choice for the chat box failed", errorSummary(err));
    return answer(null, 503);
  }
}
