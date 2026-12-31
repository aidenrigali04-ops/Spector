/*
 * Everything that can be done to an agreement, as one list the UI and the chat share. Each action names its input
 * (a schema the server checks before running it), what it does (reads, writes a draft, or reaches someone outside
 * the firm) and whether a lawyer must approve it. The server runs each as the signed-in member, so walls and
 * roles apply to the chat exactly as to a click. The chat may prepare anything; it never sends, reminds or voids
 * on its own: those come back as a proposal a lawyer approves.
 */
import { z } from "zod";

import { ROLE_KEY } from "./body";
import { FIELD_KINDS, MAX_CHOICE_LENGTH, MAX_CHOICES } from "./fields";
import { CLAUSE_CATEGORIES, TEMPLATE_CATEGORIES, templateRoles } from "./library";
import { DEFAULT_EXPIRES_IN_DAYS, DEFAULT_REMIND_EVERY_DAYS } from "./send";
import { DEFAULT_REPORT_PERIOD, REPORT_PERIODS } from "./report";
import { AGREEMENT_STATUSES, RECIPIENT_ROLES } from "./status";
import { VARIABLE_KEY } from "./variables";

const id = z.uuid();
/** A section, as its heading names it. */
const heading = z.string().trim().min(1).max(200);

export const AGREEMENT_ACTIONS = {
  list_agreements: {
    title: "Find agreements",
    description:
      "List agreements the member can see, newest activity first. Filter by status, client, matter, owner (me: the ones the member made, sent or signs; turn: waiting on the member to sign or approve now, or a draft waiting on their approval before it's sent, or sent back to them to change) or words in the title, client, matter and body.",
    effect: "read",
    approval: "none",
    input: z.object({
      status: z.enum([...AGREEMENT_STATUSES, "all"]).default("all"),
      client_id: id.optional(),
      matter_id: id.optional(),
      owner: z.enum(["anyone", "me", "turn"]).default("anyone"),
      q: z.string().max(200).default(""),
      limit: z.number().int().min(1).max(50).default(20),
    }),
  },
  agreement_report: {
    title: "Report on agreements",
    description:
      "Of the agreements sent in a period (last 30 or 90 days, this year, or all time): how many were viewed, signed, declined, expired, voided or are still out, the median time from sending to signed, and what the signed ones are worth, for the firm and by owner and by template. Counts only what the member can see.",
    effect: "read",
    approval: "none",
    input: z.object({ period: z.enum(REPORT_PERIODS).default(DEFAULT_REPORT_PERIOD) }),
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
    description:
      "The agreement templates the firm can start from (the firm's own and Spector's starters), with the parties each one is signed by.",
    effect: "read",
    approval: "none",
    input: z.object({}),
  },
  get_agreement_template: {
    title: "Read a template",
    description: "One template: its text as markup, its parties, and whether the firm can edit it (Spector's starters are duplicated to edit).",
    effect: "read",
    approval: "none",
    input: z.object({ template_id: id }),
  },
  create_agreement_template: {
    title: "Make a template",
    description:
      "A new firm template, from markup (# headings, - and 1. lists, nested two spaces in, **bold**, {{Variable.Key}}, [[kind:party]] fields, [[kind?:party]] for an optional one) and the parties who sign it, in signing order. Every party the fields name must be one of them.",
    effect: "write",
    approval: "none",
    input: z.object({
      name: z.string().trim().min(1).max(120),
      category: z.enum(TEMPLATE_CATEGORIES).default("other"),
      description: z.string().trim().max(300).default(""),
      roles: templateRoles,
      markup: z.string().max(60_000).default(""),
    }),
  },
  save_agreement_as_template: {
    title: "Save as template",
    description:
      "A new firm template from an agreement's text (variables stay variables, fields stay with their parties), signed by the parties its recipients sign as.",
    effect: "write",
    approval: "none",
    input: z.object({
      agreement_id: id,
      name: z.string().trim().min(1).max(120),
      category: z.enum(TEMPLATE_CATEGORIES).default("other"),
      description: z.string().trim().max(300).default(""),
    }),
  },
  update_agreement_template: {
    title: "Change a template",
    description:
      "Rename a firm template, recategorise it, describe it, set its parties, or replace its text with markup. Agreements already made from it don't change.",
    effect: "write",
    approval: "none",
    input: z.object({
      template_id: id,
      name: z.string().trim().min(1).max(120).optional(),
      category: z.enum(TEMPLATE_CATEGORIES).optional(),
      description: z.string().trim().max(300).optional(),
      roles: templateRoles.optional(),
      markup: z.string().max(60_000).optional(),
    }),
  },
  duplicate_agreement_template: {
    title: "Duplicate a template",
    description: "A firm copy of any template, Spector's starters included, to edit as the firm's own.",
    effect: "write",
    approval: "none",
    input: z.object({ template_id: id, name: z.string().trim().min(1).max(120).optional() }),
  },
  delete_agreement_template: {
    title: "Delete a template",
    description: "Remove a firm template. Agreements made from it stay. A lawyer, or whoever made it, can remove it.",
    effect: "write",
    approval: "none",
    input: z.object({ template_id: id }),
  },
  list_agreement_clauses: {
    title: "Find clauses",
    description: "The clause library (the firm's own and Spector's starters), searched by words or narrowed to a category, each with its text as markup.",
    effect: "read",
    approval: "none",
    input: z.object({
      q: z.string().trim().max(200).optional(),
      category: z.enum(CLAUSE_CATEGORIES).optional(),
      limit: z.number().int().min(1).max(100).default(30),
    }),
  },
  add_agreement_clause: {
    title: "Insert a clause",
    description: "Put a clause from the library into a draft: after the paragraph that says `after`, or, when the clause has its own heading, after the section that paragraph is in. Without `after`, it goes after the last words, before the signatures.",
    effect: "write",
    approval: "none",
    input: z.object({ agreement_id: id, clause_id: id, after: z.string().trim().max(200).optional() }),
  },
  create_agreement_clause: {
    title: "Save a clause",
    description: "A new clause in the firm's library, from markup, to insert into drafts later.",
    effect: "write",
    approval: "none",
    input: z.object({
      title: z.string().trim().min(1).max(120),
      category: z.enum(CLAUSE_CATEGORIES).default("general"),
      markup: z.string().trim().min(1).max(20_000),
    }),
  },
  update_agreement_clause: {
    title: "Change a clause",
    description: "Retitle, recategorise or rewrite (as markup) one of the firm's clauses. Drafts it was inserted into don't change.",
    effect: "write",
    approval: "none",
    input: z.object({
      clause_id: id,
      title: z.string().trim().min(1).max(120).optional(),
      category: z.enum(CLAUSE_CATEGORIES).optional(),
      markup: z.string().trim().min(1).max(20_000).optional(),
    }),
  },
  delete_agreement_clause: {
    title: "Delete a clause",
    description: "Remove one of the firm's clauses from the library. A lawyer, or whoever saved it, can remove it.",
    effect: "write",
    approval: "none",
    input: z.object({ clause_id: id }),
  },
  create_agreement: {
    title: "Create an agreement",
    description:
      "Start a draft from a template, filed under a client (and optionally one of its matters). Variables the record knows are filled in; recipients default to the client's contact and the responsible lawyer. template_id null starts a blank one, with a line each for the client and the firm to sign.",
    effect: "write",
    approval: "none",
    input: z.object({
      template_id: id.nullable(),
      client_id: id,
      matter_id: id.nullable().default(null),
      title: z.string().trim().min(1).max(200).optional(),
      contact_person_id: id.optional(),
    }),
  },
  create_agreements_for_clients: {
    title: "Create one agreement per client",
    description:
      "Bulk send's first step: from one template, a draft for each client given (up to 25), each filled from its own record (its variables, its first contact with an email signing for the client, its responsible lawyer for the firm). All or none: a client the member can't see refuses the lot. Returns each draft with what still stops it being sent; a lawyer sends the ready ones with send_agreement.",
    effect: "write",
    approval: "none",
    input: z.object({ template_id: id, client_ids: z.array(id).min(1).max(25) }),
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
    description: "Set the values of a draft's variables (for example Fee.Retainer = \"$5,000\"). An empty value clears one. With expected, nothing is set unless each value named there still reads as it says (empty for one that's empty): for a change made from what was read a while ago.",
    effect: "write",
    approval: "none",
    input: z.object({
      agreement_id: id,
      values: z.record(z.string().regex(VARIABLE_KEY), z.string().max(2000)),
      expected: z.record(z.string().regex(VARIABLE_KEY), z.string().max(2000)).optional(),
    }),
  },
  add_agreement_recipient: {
    title: "Add a recipient",
    description: "Add a signer, approver or CC to a draft, optionally as one of the template's parties (role_key). A signer added without one gets a party of their own: the reply's `party`, to place their fields with.",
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
      "Replace a draft's whole text. Write it as markup: '# ' a title, '## ' a heading, '- ' a bullet ('1. ' numbered; two spaces in for a list inside an item), **bold**, a blank line between paragraphs, {{Group.Key}} for a variable the record fills (Client.Name, Contact.Name, Matter.Name, Lawyer.Name, Firm.Name, Fee.Retainer, Fee.HourlyRate, Engagement.Scope, Agreement.Date…) and [[kind:party]] or [[kind:party:Label]] for a field a party fills (add ? after the kind for an optional field, ! for a required checkbox; a dropdown's choices after =, split by |, as [[dropdown:client:Billing=Monthly|Quarterly]]) (kinds: signature, initials, date, name, email, text, checkbox, dropdown; parties as the recipients sign: client, firm, party_a, party_b).",
    effect: "write",
    approval: "none",
    input: z.object({ agreement_id: id, markup: z.string().trim().min(1).max(100_000) }),
  },
  add_agreement_text: {
    title: "Add a passage",
    description:
      "Add a passage to a draft (same markup as write_agreement_body): after the first paragraph or heading whose text contains `after`, or, when the passage starts with a heading, after the section that's in. Without `after`, it goes after the last words, before the signatures.",
    effect: "write",
    approval: "none",
    input: z.object({
      agreement_id: id,
      markup: z.string().trim().min(1).max(50_000),
      after: z.string().trim().min(1).max(200).optional(),
    }),
  },
  replace_agreement_text: {
    title: "Replace words",
    description:
      "Replace words in a draft's text: `find` is copied exactly from one sentence of the text and must be there only once; `replace` takes its place, and empty takes the words out. Formatting stays. Words that a variable or a signer's field fills in can't be found: change the variable.",
    effect: "write",
    approval: "none",
    input: z.object({ agreement_id: id, find: z.string().min(1).max(2000), replace: z.string().max(4000) }),
  },
  move_agreement_section: {
    title: "Move a section",
    description:
      "Move a section of a draft (a heading and everything under it) to just before or just after another, each named by its heading. Sections numbered in order are renumbered; `check` lists what the text still says of a number that changed, such as “Section 3”, for someone to check; `uncounted` says some numbering (“II.”, “(b)”) was left as it was and needs a look.",
    effect: "write",
    approval: "none",
    input: z
      .object({ agreement_id: id, section: heading, before: heading.optional(), after: heading.optional() })
      .refine((i) => (i.before === undefined) !== (i.after === undefined), "Say which section it goes before, or which it goes after."),
  },
  remove_agreement_section: {
    title: "Delete a section",
    description:
      "Take a section (a heading and everything under it) out of a draft, named by its heading. The sections after it are renumbered; `section` is the one it took out; `check` lists what the text still says of a number that changed or went; `uncounted` says some numbering was left as it was and needs a look.",
    effect: "write",
    approval: "none",
    input: z.object({ agreement_id: id, section: heading }),
  },
  add_agreement_field: {
    title: "Place a field",
    description:
      "Put a field a party fills (a signature, initials, the date they sign…) on its own line in a draft: after the first paragraph or heading whose text contains `after`, or at the end. A dropdown offers `choices` (without them, Option 1 and Option 2).",
    effect: "write",
    approval: "none",
    input: z.object({
      agreement_id: id,
      kind: z.enum(FIELD_KINDS),
      party: z.string().regex(ROLE_KEY),
      label: z.string().trim().min(1).max(80).optional(),
      required: z.boolean().optional(),
      after: z.string().trim().min(1).max(200).optional(),
      choices: z.array(z.string().trim().min(1).max(MAX_CHOICE_LENGTH)).min(1).max(MAX_CHOICES).optional(),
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
      "Send a ready draft for signature: its text and values are frozen, each signer gets a signing link (one at a time, in order, when signing order is on), and the messages wait in the outbox for the firm to pass on (copy the link or open it in their mail app: there is no email service). Ready means: someone signs, every party with fields has a signer, every signer has a field, and no variable is empty. With sign_first, the lawyer sending it (who must be one of its signers) signs first: they go to the front of the signing order, the result's sign_path is their own signing page, and everyone else's link opens once they've signed, so the client receives a copy the firm has already signed. Someone at the firm signs in Spector, never by a link passed on to themselves. A draft someone was asked to approve sends only once approved, and only as it was approved (see request_agreement_approval). With retainer, the client's signers are asked for that much, into the firm's trust account, once everyone has signed: only on a matter whose billing the lawyer sees, and only when they name the amount themselves. The chat never signs for anyone: it hands the lawyer the page.",
    effect: "send",
    approval: "lawyer",
    input: z.object({
      agreement_id: id,
      subject: z.string().trim().max(200).optional(),
      message: z.string().trim().max(4000).optional(),
      expires_in_days: z.number().int().min(1).max(365).default(DEFAULT_EXPIRES_IN_DAYS),
      remind_every_days: z.number().int().min(1).max(30).nullable().default(DEFAULT_REMIND_EVERY_DAYS),
      sign_first: z.boolean().default(false),
      /** Money asked of the client once everyone has signed, into trust: cents, and the days after signing it's due. */
      retainer: z
        .object({ amount_cents: z.number().int().min(1).max(9_999_999_999), due_in_days: z.number().int().min(0).max(365) })
        .nullable()
        .default(null),
    }),
  },
  get_my_signing_link: {
    title: "Sign it yourself",
    description:
      "The signed-in member's own signing page for an agreement they sign or approve, when it's their turn: the link to open so they sign it in Spector. Refused, saying why, when they aren't on it, it isn't their turn yet (naming who signs first), they've already signed, or it isn't out for signature. The chat never signs: it offers the link.",
    effect: "read",
    approval: "none",
    input: z.object({ agreement_id: id }),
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
  change_agreement_recipient: {
    title: "Change a recipient",
    description:
      "Put someone else in a recipient's place on an agreement out for signature, without reverting it, so nobody who already signed has to sign again (the client's contact changed, an email was wrong). Only someone still to sign or approve, or a CC, can be changed. A different email is a different person: the old link stops working, the old recipient is told they needn't sign if their link had been passed on, and the new one gets a link of their own now if it was their turn (else when it comes). The same email corrects their name and keeps the link. The agreement's text stays as sent: if it names the old recipient, revert it to a draft instead. The result's link says which: new, kept, later or none (a CC).",
    effect: "send",
    approval: "lawyer",
    input: z.object({
      agreement_id: id,
      recipient_id: id,
      name: z.string().trim().min(1).max(200),
      email: z.email().max(320),
      person_id: id.nullable().default(null),
      reason: z.string().trim().max(500).nullable().default(null),
    }),
  },
  start_in_person_signing: {
    title: "Sign in person",
    description:
      "Open an agreement out for signature on this device for a client who is here to sign it in person (at the office, say), without sending them anything. Only for a signer or approver outside the firm whose turn it is; someone at the firm signs from their own account. Returns the page to open (path) and when it stops opening (expires_at, two hours on); hand the device to them there. Their emailed link keeps working, and the trail records what they did as done in person and who hosted it.",
    effect: "write",
    approval: "lawyer",
    input: z.object({ agreement_id: id, recipient_id: id }),
  },
  set_agreement_access_code: {
    title: "Set an access code",
    description:
      "Require a code before a recipient outside the firm can open their signing link (PandaDoc's passcode): set it on a draft or an agreement out for signature, change it, or remove it with code null. The lawyer tells the code to the recipient themselves, by phone or in person; Spector never sends it and can't show it again. 6 to 20 letters or digits; spaces and case don't matter. Five wrong tries lock the link for 15 minutes. A new code makes anyone who entered the old one enter it again. Signing in person doesn't ask for it. Not for a CC or someone at the firm (removing one is always allowed while the agreement is open).",
    effect: "write",
    approval: "lawyer",
    input: z.object({ agreement_id: id, recipient_id: id, code: z.string().trim().min(1).max(40).nullable() }),
  },
  list_agreement_approvers: {
    title: "Who can approve it",
    description:
      "The lawyers who could approve a draft before it's sent: the firm's owners, admins and attorneys who can open it (its matter's wall applies), never the one asking. Use their user_id with request_agreement_approval.",
    effect: "read",
    approval: "none",
    input: z.object({ agreement_id: id }),
  },
  request_agreement_approval: {
    title: "Ask for approval",
    description:
      "Ask a lawyer to approve a draft before it's sent (PandaDoc's approval workflow), with an optional note: a paralegal or junior associate's draft checked by a supervising attorney. They're told in Spector. Until they approve it, it can't be sent; their approval is of the agreement as they saw it (its text, values and who it goes to), so any change after it asks again. Not yourself; not while someone is already asked, nor when it's approved as it stands. After changes were asked for, asking again (of anyone) starts over. Where it stands is on get_agreement as approval.",
    effect: "write",
    approval: "none",
    input: z.object({
      agreement_id: id,
      approver_id: id,
      note: z.string().trim().max(1000).optional(),
    }),
  },
  decide_agreement_approval: {
    title: "Approve, or ask for changes",
    description:
      "The approver's answer to a request to approve a draft: approve it (it can then be sent as it is), or ask for changes with a note saying what (it then can't be sent until someone approves it again). Only the lawyer who was asked decides; whoever asked is told. Pass approval.fingerprint from get_agreement so it's refused if the agreement changed since it was read. The chat never decides for them: propose it, and the lawyer confirms it.",
    effect: "write",
    approval: "lawyer",
    input: z.object({
      agreement_id: id,
      approve: z.boolean(),
      note: z.string().trim().max(1000).optional(),
      /** approval.fingerprint as get_agreement gave it: refused if the agreement changed since, so nobody approves a version they didn't read. */
      fingerprint: z
        .string()
        .regex(/^[0-9a-f]{64}$/)
        .optional(),
    }),
  },
  withdraw_agreement_approval: {
    title: "Withdraw the approval request",
    description:
      "Take back a request to approve a draft that's still waiting: whoever asked, or an owner or admin. A first request leaves the draft as if nobody had asked, so it sends without an approval; one asked again after a decision brings that decision back (changes asked for, or the approval of what it was then), so a decision always stands.",
    effect: "write",
    approval: "none",
    input: z.object({ agreement_id: id }),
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


