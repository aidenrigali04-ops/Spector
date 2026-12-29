import { unstable_rethrow } from "next/navigation";
import { saveExpense, type ExpenseInput } from "@/app/(paper)/(app)/invoices/time/actions";
import { RECEIPT_BYTES, RECEIPT_RULE } from "@/lib/receipts";
import { currentMember, foundationOn } from "@/lib/member";
import { fromThisSite } from "@/server/docs/from-this-site";

/** Private to the person who asked: no shared cache may keep it. */
const answer = (body: object, status: number) => Response.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
const FAILED = { ok: false, message: "Something went wrong. Try again." };

/**
 * Records or edits an expense with its receipt: POST multipart { id?, version?, input?, receipt }, `input` as JSON and
 * left out to attach the receipt alone. A route because a server action takes 1 MB at most; `saveExpense` checks and
 * saves. 200 with what it says; 403 from another site; 404 when nobody is signed in; 413 for more than a receipt.
 */
export async function POST(request: Request) {
  if (!foundationOn(process.env)) return answer(FAILED, 404);
  if (!fromThisSite(request)) return answer(FAILED, 403);
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("multipart/form-data")) return answer(FAILED, 415);
  if (Number(request.headers.get("content-length") ?? 0) > RECEIPT_BYTES + 64 * 1024) return answer({ ok: false, message: RECEIPT_RULE }, 413);
  try {
    if (!(await currentMember())) return answer(FAILED, 404);
    let form: FormData;
    let input: ExpenseInput | null;
    try {
      form = await request.formData();
      const said = form.get("input");
      input = typeof said === "string" ? (JSON.parse(said) as ExpenseInput) : null;
    } catch {
      return answer(FAILED, 400);
    }
    const [id, version] = [form.get("id"), Number(form.get("version") ?? NaN)];
    return answer(await saveExpense(typeof id === "string" ? id : null, Number.isInteger(version) ? version : null, input, form), 200);
  } catch (err) {
    unstable_rethrow(err);
    console.error("[spector] Could not save an expense with its receipt", err);
    return answer(FAILED, 500);
  }
}
