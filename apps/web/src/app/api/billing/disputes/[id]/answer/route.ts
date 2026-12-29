import { DISPUTE_FILES_TOO_BIG } from "@spector/core";
import { unstable_rethrow } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { currentMember, foundationOn } from "@/lib/member";
import { answerDispute, MAX_ANSWER_BYTES } from "@/server/billing/disputes";
import { fromThisSite } from "@/server/docs/from-this-site";

/** Private to the person who asked: no shared cache may keep it. */
const answer = (body: { ok: true } | { ok: false; message: string }, status: number) => Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
const FAILED = "Something went wrong. Try again.";

/**
 * The firm's answer to a dispute, with its files: POST multipart { answer, withInvoice?: "1", file* }. A route and not a
 * server action, which takes 1 MB at most. 200 { ok, message? }, whether the bank took it or why not; 403 from another
 * site; 404 when nobody is signed in; 413 for more than the bank reads.
 */
export async function POST(request: Request, ctx: RouteContext<"/api/billing/disputes/[id]/answer">) {
  if (!foundationOn(process.env)) return answer({ ok: false, message: FAILED }, 404);
  if (!fromThisSite(request)) return answer({ ok: false, message: FAILED }, 403);
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("multipart/form-data")) return answer({ ok: false, message: FAILED }, 415);
  if (Number(request.headers.get("content-length") ?? 0) > MAX_ANSWER_BYTES) return answer({ ok: false, message: DISPUTE_FILES_TOO_BIG }, 413);
  try {
    if (!(await currentMember())) return answer({ ok: false, message: FAILED }, 404);
    const { id } = await ctx.params;
    if (!z.uuid().safeParse(id).success) return answer({ ok: false, message: FAILED }, 404);
    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return answer({ ok: false, message: FAILED }, 400);
    }
    const text = form.get("answer");
    const picked = form.getAll("file").filter((f): f is File => f instanceof File && f.name !== "");
    const files = await Promise.all(picked.map(async (f) => ({ name: f.name.trim().slice(0, 200) || "File", type: f.type, bytes: Buffer.from(await f.arrayBuffer()) })));
    const result = await answerDispute(id, { text: typeof text === "string" ? text : "", files, withInvoice: form.get("withInvoice") === "1" });
    if (!result.ok) return answer(result, 200);
    revalidatePath("/invoices");
    return answer({ ok: true }, 200);
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Could not answer a dispute", err);
    return answer({ ok: false, message: FAILED }, 500);
  }
}
