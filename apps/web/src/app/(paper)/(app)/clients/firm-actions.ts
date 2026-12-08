"use server";

import { createClient } from "@spector/db";
import { revalidatePath } from "next/cache";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import type { FormState } from "@/components/firm/form-bits";
import { firmContext } from "@/lib/firm";
import { canCreateWork } from "@/lib/firm-rules";

export type { FormState };

const NewClient = z.object({
  name: z.string().trim().min(1, "Enter a name.").max(200, "Use 200 characters or fewer."),
  kind: z.enum(["organization", "person"]),
});

/** Creates a client as the member, then opens it. Only owners, admins and attorneys; the database decides too. */
export async function createClientAction(_prev: FormState, data: FormData): Promise<FormState> {
  const { db, member } = await firmContext();
  if (!canCreateWork(member.role)) notFound();
  const parsed = NewClient.safeParse({ name: data.get("name") ?? "", kind: data.get("kind") });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    if (issue?.path[0] === "name") return { error: issue.message, field: "name" };
    notFound();
  }
  const result = await createClient(db, member, parsed.data);
  if ("error" in result) {
    if (result.error === "name_taken")
      return { error: "A client with this name already exists.", field: "name" };
    notFound();
  }
  revalidatePath("/clients");
  redirect(`/clients/${result.id}`);
}
