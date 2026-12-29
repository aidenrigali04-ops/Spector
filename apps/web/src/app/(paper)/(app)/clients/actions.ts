"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { checkExtras, Extras, saveExtras } from "@/server/crm/paste";
import { asViewer, call, pgCode } from "@/server/sql";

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
  /** What was filled in from something pasted, and has no box in the form (Smart fill). */
  extras: Extras.optional(),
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
  const extras = await checkExtras("client", v.extras ?? [], ["kind", "name", "email", "phone"]);
  if (!extras.ok) return { error: extras.message };
  let id: string;
  try {
    id = await asViewer(async (q, viewer) => {
      const made = await call<string>(
        q,
        `public.create_client(p_id => $1, p_firm => $2, p_kind => $3::public.client_kind, p_name => $4, p_status => $5::public.client_status,
                              p_email => $6, p_phone => $7, p_responsible => $8::uuid, p_practice_area => $9)`,
        [v.id, viewer.firm.id, v.kind, v.name, v.status, v.email ?? null, v.phone ?? null, v.responsibleId ?? null, v.practiceArea ?? null],
      );
      await saveExtras(q, "client", made, extras.values);
      return made;
    });
  } catch (err) {
    // The firm's client names are unique among the clients you can read (a walled one is never confirmed).
    if (pgCode(err) === "23505") return { error: "A client with this name already exists.", field: "name" };
    console.error("[spector] Could not create a client", err);
    return { error: "Couldn't create the client. Try again." };
  }
  refresh();
  return { id };
}
