"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { createSupabase } from "@/server/supabase";
import { getViewer } from "@/server/viewer";

/** A plain check that catches typos; the address is the client's to get right. */
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const optional = (max: number, tooLong: string) =>
  z
    .string()
    .trim()
    .max(max, tooLong)
    .optional()
    .transform((v) => v || undefined);

const CreateClient = z.object({
  /** Made by the form when it opened: the same form sent twice creates one client. */
  id: z.uuid(),
  kind: z.enum(["organization", "person"]),
  name: z.string().trim().min(1, "Enter the client's name.").max(200, "Keep the name under 200 characters."),
  email: optional(254, "Keep the email under 254 characters.").refine((v) => !v || EMAIL.test(v), "Enter an email address like name@example.com."),
  phone: optional(40, "Keep the phone number under 40 characters."),
  status: z.enum(["lead", "client"]),
  responsibleId: z.uuid().nullable(),
  practiceArea: optional(80, "Keep the practice area under 80 characters."),
});

export type CreateClientInput = z.input<typeof CreateClient>;
export type CreateClientField = "name" | "email" | "phone" | "practiceArea";
export type CreateClientResult = { id: string } | { error: string; field?: CreateClientField };

const FIELDS = new Set<string>(["name", "email", "phone", "practiceArea"]);

/**
 * Creates a client in the signed-in person's firm. The database runs the conflict search on the
 * name as it saves, and keeps it in the audit event; the list on screen refreshes to include them.
 */
export async function createClient(input: CreateClientInput): Promise<CreateClientResult> {
  const parsed = CreateClient.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    const field = String(issue.path[0]);
    return FIELDS.has(field) ? { error: issue.message, field: field as CreateClientField } : { error: "Couldn't create the client. Try again." };
  }
  const v = parsed.data;
  const [viewer, supabase] = await Promise.all([getViewer(), createSupabase()]);
  const { data, error } = await supabase.rpc("create_client", {
    p_id: v.id,
    p_firm: viewer.firm.id,
    p_kind: v.kind,
    p_name: v.name,
    p_status: v.status,
    p_email: v.email,
    p_phone: v.phone,
    p_responsible: v.responsibleId ?? undefined,
    p_practice_area: v.practiceArea,
  });
  if (error) {
    console.error("[specter] Could not create a client", error);
    return { error: "Couldn't create the client. Try again." };
  }
  refresh();
  return { id: data };
}
