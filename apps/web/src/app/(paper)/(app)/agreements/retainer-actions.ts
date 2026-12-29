"use server";

import { revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { askRetainerNowOn } from "@/server/agreements/retainers";
import { refusalOf } from "@/server/agreements/run";
import { deliverDueEmail } from "@/server/billing/email";
import { asViewer } from "@/server/sql";

/** Asks the client for the retainer that couldn't be asked for as the agreement was signed. The database decides who may, and it's asked once. */
export async function askForRetainerNow(agreementId: string): Promise<{ ok: true } | { ok: false; message: string }> {
  if (!z.uuid().safeParse(agreementId).success) return { ok: false, message: "That agreement isn't there any more. Refresh the page." };
  try {
    await asViewer((q) => askRetainerNowOn(q, agreementId));
  } catch (err) {
    unstable_rethrow(err);
    const { error, message } = refusalOf(err);
    if (error === "failed") console.error("[spector] An agreement's retainer couldn't be asked for", err);
    return { ok: false, message };
  }
  after(async () => {
    try {
      await deliverDueEmail(null);
    } catch (err) {
      console.error("[spector] An agreement's retainer request was queued but not sent yet", err);
    }
  });
  revalidatePath("/agreements", "layout");
  revalidatePath("/invoices", "layout");
  return { ok: true };
}
