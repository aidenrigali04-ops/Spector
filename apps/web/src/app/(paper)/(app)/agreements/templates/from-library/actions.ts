"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { runAgreementAction } from "@/server/agreements/run";

/** What the site's page kept in the tab: which template, and what was filled in. Never its text, which is the library's. */
const kept = z.object({ slug: z.string().max(80), values: z.record(z.string().max(60), z.string().max(8000)) });

/** Makes a template filled in on the site one of the firm's own, as the signed-in member. */
export async function addFromLibrary(input: unknown): Promise<{ ok: true; id: string } | { ok: false; message: string }> {
  // The library is large and used only here, so it's loaded when someone brings a template.
  const [{ findTemplate }, { firmTemplate }] = await Promise.all([import("@/components/site/templates/catalog"), import("@/components/site/templates/firm-template")]);
  const read = kept.safeParse(input);
  const template = read.success ? findTemplate(read.data.slug) : undefined;
  if (!read.success || !template) return { ok: false, message: "That template couldn’t be found. Pick it again from the library." };
  const made = await runAgreementAction("create_agreement_template", firmTemplate(template, read.data.values), "ui");
  if (!made.ok) return { ok: false, message: made.message };
  revalidatePath("/agreements", "layout");
  return { ok: true, id: (made.data as { template_id: string }).template_id };
}
