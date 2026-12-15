/*
 * Everything that can be done to an agreement, as one list the UI and the chat share. Each action names its input
 * (a schema the server checks before running it), what it does (reads, writes a draft, or reaches someone outside
 * the firm) and whether a lawyer must approve it. The server runs each as the signed-in member, so walls and
 * roles apply to the chat exactly as to a click. The chat may prepare anything; it never sends, reminds or voids
 * on its own: those come back as a proposal a lawyer approves.
 */
import { z } from "zod";

import { ROLE_KEY } from "./body";
import { FIELD_KINDS } from "./fields";
import { DEFAULT_EXPIRES_IN_DAYS, DEFAULT_REMIND_EVERY_DAYS } from "./send";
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
      role_key: z.string().regex(ROLE_KEY).nullable().default(null),
      person_id: id.nullable().default(null),
    }),
  },
  write_agreement_body: {
    title: "Write the text",
    description:
      "Replace a draft's whole text. Write it as markup: '# ' a title, '## ' a heading, '- ' a bullet, **bold**, a blank line between paragraphs, {{Group.Key}} for a variable the record fills (Client.Name, Contact.Name, Matter.Name, Lawyer.Name, Firm.Name, Fee.Retainer, Fee.HourlyRate, Engagement.Scope, Agreement.Date…) and [[kind:party]] or [[kind:party:Label]] for a field a party fills (kinds: signature, initials, date, name, email, text, checkbox, dropdown; parties as the recipients sign: client, firm, party_a, party_b).",
    effect: "write",
    approval: "none",
    input: z.object({ agreement_id: id, markup: z.string().trim().min(1).max(100_000) }),
  },
  add_agreement_text: {
    title: "Add a passage",
    description:
      "Add a passage to a draft (same markup as write_agreement_body): after the first paragraph or heading whose text contains `after`, or at the end.",
    effect: "write",
    approval: "none",
    input: z.object({
      agreement_id: id,
      markup: z.string().trim().min(1).max(50_000),
      after: z.string().trim().min(1).max(200).optional(),
    }),
  },
  add_agreement_field: {
    title: "Place a field",
    description:
      "Put a field a party fills (a signature, initials, the date they sign…) on its own line in a draft: after the first paragraph or heading whose text contains `after`, or at the end.",
    effect: "write",
    approval: "none",
    input: z.object({
      agreement_id: id,
      kind: z.enum(FIELD_KINDS),
      party: z.string().regex(ROLE_KEY),
      label: z.string().trim().min(1).max(80).optional(),
      required: z.boolean().optional(),
      after: z.string().trim().min(1).max(200).optional(),
    }),
  },
  set_agreement_signing_order: {
    title: "Signing order",
    description:
      "Turn a draft's signing order on (recipients sign one after another, each link opening when the one before signs) or off (everyone signs at once).",
    effect: "write",
    approval: "none",
    input: z.object({ agreement_id: id, on: z.boolean() }),
  },
  move_agreement_recipient: {
    title: "Reorder recipients",
    description: "Move a draft's recipient to a place in the signing order (1 is first).",
    effect: "write",
    approval: "none",
    input: z.object({ agreement_id: id, recipient_id: id, position: z.number().int().min(1).max(50) }),
  },
  remove_agreement_recipient: {
    title: "Remove a recipient",
    description: "Remove a recipient from a draft.",
    effect: "write",
    approval: "none",
    input: z.object({ agreement_id: id, recipient_id: id }),
  },
  send_agreement: {
    title: "Send for signature",
    description:
      "Send a ready draft for signature: its text and values are frozen, each signer gets a signing link (one at a time, in order, when signing order is on), and the messages wait in the outbox for the firm to pass on (copy the link or open it in their mail app: there is no email service). Ready means: someone signs, every party with fields has a signer, every signer has a field, and no variable is empty.",
    effect: "send",
    approval: "lawyer",
    input: z.object({
      agreement_id: id,
      subject: z.string().trim().max(200).optional(),
      message: z.string().trim().max(4000).optional(),
      expires_in_days: z.number().int().min(1).max(365).default(DEFAULT_EXPIRES_IN_DAYS),
      remind_every_days: z.number().int().min(1).max(30).nullable().default(DEFAULT_REMIND_EVERY_DAYS),
    }),
  },
  list_agreement_outbox: {
    title: "Messages to pass on",
    description:
      "The signing requests, reminders and notices the firm still has to pass on (or all of them), newest first, each with who it's for and its signing link.",
    effect: "read",
    approval: "none",
    input: z.object({
      agreement_id: id.optional(),
      waiting_only: z.boolean().default(true),
      limit: z.number().int().min(1).max(100).default(50),
    }),
  },
  remind_agreement: {
    title: "Remind",
    description:
      "Remind whoever an agreement out for signature is waiting on, now: a reminder for each goes in the outbox, carrying their signing link, for the firm to pass on. Reminders also come due on their own every few days when the agreement was sent with them on.",
    effect: "send",
    approval: "lawyer",
    input: z.object({ agreement_id: id }),
  },
  void_agreement: {
    title: "Void",
    description:
      "Withdraw an agreement out for signature, saying why (the reason stays with the firm). Its signing links stop working, and anyone already sent one gets a notice in the outbox. To change it and send it again instead, revert it to a draft.",
    effect: "send",
    approval: "lawyer",
    input: z.object({ agreement_id: id, reason: z.string().trim().min(1).max(500) }),
  },
  revert_agreement: {
    title: "Revert to draft",
    description:
      "Take a sent, declined, expired or voided agreement back to a draft to change it. Every signature and signing link on it is cleared, so it has to be sent again. A completed agreement is a signed record and can't be reverted: duplicate it.",
    effect: "write",
    approval: "lawyer",
    input: z.object({ agreement_id: id }),
  },
  duplicate_agreement: {
    title: "Duplicate",
    description:
      'A new draft from any agreement, sent or not: the same text, values and recipients, nobody signed, under the same client and matter. Titled "Copy of …" unless a title is given.',
    effect: "write",
    approval: "none",
    input: z.object({ agreement_id: id, title: z.string().trim().max(200).optional() }),
  },
  get_signed_copy: {
    title: "Signed copy and certificate",
    description:
      "Where to open an agreement's signed copy with its certificate of completion (who signed, when, from where, and the document's SHA-256 fingerprints), to print or save as PDF. Available once it's sent; final once it's completed.",
    effect: "read",
    approval: "none",
    input: z.object({ agreement_id: id }),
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


