/*
 * Everything that can be done to an agreement, as one list the UI and the chat share. Each action names its input
 * (a schema the server checks before running it), what it does (reads, writes a draft, or reaches someone outside
 * the firm) and whether a lawyer must approve it. The server runs each as the signed-in member, so walls and
 * roles apply to the chat exactly as to a click. The chat may prepare anything; it never sends, reminds or voids
 * on its own: those come back as a proposal a lawyer approves.
 */
import { z } from "zod";

import { AGREEMENT_STATUSES, RECIPIENT_ROLES } from "./status";
import { VARIABLE_KEY } from "./variables";

const id = z.uuid();

export const AGREEMENT_ACTIONS = {
  list_agreements: {
    title: "Find agreements",
    description:
      "List agreements the member can see, newest activity first. Filter by status, client, owner (me) or words in the title and body.",
    effect: "read",
    approval: "none",
    input: z.object({
      status: z.enum([...AGREEMENT_STATUSES, "all"]).default("all"),
      client_id: id.optional(),
      owner: z.enum(["anyone", "me"]).default("anyone"),
      q: z.string().max(200).default(""),
      limit: z.number().int().min(1).max(50).default(20),
    }),
  },
  get_agreement: {
    title: "Open an agreement",
    description: "One agreement: its status, recipients and their states, variables (and which are empty), fields and trail.",
    effect: "read",
    approval: "none",
    input: z.object({ agreement_id: id }),
  },
  list_agreement_templates: {
    title: "List templates",
    description: "The agreement templates the firm can start from, with the parties each one is signed by.",
    effect: "read",
    approval: "none",
    input: z.object({}),
  },
  create_agreement: {
    title: "Create an agreement",
    description:
      "Start a draft from a template, filed under a client (and optionally one of its matters). Variables the record knows are filled in; recipients default to the client's contact and the responsible lawyer.",
    effect: "write",
    approval: "none",
    input: z.object({
      template_id: id,
      client_id: id,
      matter_id: id.nullable().default(null),
      title: z.string().trim().min(1).max(200).optional(),
      contact_person_id: id.optional(),
    }),
  },
  rename_agreement: {
    title: "Rename",
    description: "Change a draft's title.",
    effect: "write",
    approval: "none",
    input: z.object({ agreement_id: id, title: z.string().trim().min(1).max(200) }),
  },
  set_agreement_variables: {
    title: "Fill variables",
    description: "Set the values of a draft's variables (for example Fee.Retainer = \"$5,000\"). An empty value clears one.",
    effect: "write",
    approval: "none",
    input: z.object({
      agreement_id: id,
      values: z.record(z.string().regex(VARIABLE_KEY), z.string().max(2000)),
    }),
  },
  add_agreement_recipient: {
    title: "Add a recipient",
    description: "Add a signer, approver or CC to a draft, optionally as one of the template's parties (role_key).",
    effect: "write",
    approval: "none",
    input: z.object({
      agreement_id: id,
      name: z.string().trim().min(1).max(200),
      email: z.email(),
      role: z.enum(RECIPIENT_ROLES).default("signer"),
      role_key: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/).nullable().default(null),
      person_id: id.nullable().default(null),
    }),
  },
  remove_agreement_recipient: {
    title: "Remove a recipient",
    description: "Remove a recipient from a draft.",
    effect: "write",
    approval: "none",
    input: z.object({ agreement_id: id, recipient_id: id }),
  },
  delete_agreement: {
    title: "Delete",
    description: "Move an agreement to the trash. It can be restored for 30 days.",
    effect: "write",
    approval: "none",
    input: z.object({ agreement_id: id }),
  },
} as const satisfies Record<
  string,
  {
    title: string;
    description: string;
    effect: "read" | "write" | "send";
    approval: "none" | "lawyer";
    input: z.ZodType;
  }
>;

export type AgreementActionName = keyof typeof AGREEMENT_ACTIONS;
export type AgreementActionInput<N extends AgreementActionName> = z.output<(typeof AGREEMENT_ACTIONS)[N]["input"]>;

export const AGREEMENT_ACTION_NAMES = Object.keys(AGREEMENT_ACTIONS) as AgreementActionName[];

export function isAgreementAction(name: string): name is AgreementActionName {
  return Object.hasOwn(AGREEMENT_ACTIONS, name);
}

/** The actions as tool definitions: a name, what it does and its input as JSON Schema. Provider-neutral. */
export function agreementToolDefinitions(): { name: AgreementActionName; description: string; input_schema: unknown }[] {
  return AGREEMENT_ACTION_NAMES.map((name) => {
    const a = AGREEMENT_ACTIONS[name];
    const approval = (a.approval as string) === "lawyer" ? " A lawyer must approve it before it runs." : "";
    return { name, description: a.description + approval, input_schema: z.toJSONSchema(a.input, { io: "input" }) };
  });
}

/** Checks an action's input; the parsed value has its defaults filled. */
export function parseAgreementAction<N extends AgreementActionName>(
  name: N,
  input: unknown,
): { ok: true; value: AgreementActionInput<N> } | { ok: false; error: string } {
  const r = AGREEMENT_ACTIONS[name].input.safeParse(input ?? {});
  if (r.success) return { ok: true, value: r.data as AgreementActionInput<N> };
  return { ok: false, error: r.error.issues.map((i) => `${i.path.join(".") || "input"}: ${i.message}`).join("; ") };
}


