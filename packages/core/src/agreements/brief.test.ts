import { describe, expect, it } from "vitest";
import { agreementBrief, type BriefAgreement } from "./brief";
import { fieldsIn } from "./fields";
import { markupToDoc } from "./markup";
import type { SigningStep } from "./steps";

const content = markupToDoc("# Engagement letter\n\n## Fees\n\nThe rate is {{Fee.HourlyRate}} for every hour our lawyers spend on {{Matter.Name}}.\n\n[[initials:client]]\n\n## Ending\n\nEither of us may end this at any time, in writing.\n\n**Client**\n\n[[signature:client]]");
const agreement: BriefAgreement = {
  title: "Engagement letter",
  status: "draft",
  client_name: "Bellhaven Marine Supply",
  matter_title: "Harbor lease",
  content,
  variables: { "Fee.HourlyRate": "$450" },
  fields: fieldsIn(content),
  recipients: [
    { name: "Marcus Hale", role: "signer", role_key: "client", status: "pending" },
    { name: "Lena Ortiz", role: "cc", role_key: null, status: "pending" },
  ],
};
const step = (label: string, state: SigningStep["state"], detail: string, names?: string): SigningStep => ({ key: label, kind: "sign", label, names, detail, state, tone: "neutral", recipients: [] }) as unknown as SigningStep;
const steps = [step("Draft", "current", "Not ready to send"), step("Marcus signs", "todo", "First to sign", "Marcus Hale")];

describe("what a question about an agreement carries", () => {
  const text = agreementBrief(agreement, steps, ["Matter.Name is empty."]);

  it("is where it stands, who is on it, what's left, then its words as they read now", () => {
    expect(text.split("\n\n")[0]).toBe("Agreement: Engagement letter\nClient: Bellhaven Marine Supply\nMatter: Harbor lease\nStatus: Draft, step 1 of 2");
    expect(text).toContain("Steps:\n1. Draft: Not ready to send (now)\n2. Marcus signs (Marcus Hale): First to sign (to come)");
    expect(text).toContain("- Marcus Hale, signer");
    expect(text).toContain("for Marcus Hale, in Fees");
    expect(text).toContain("Signature for Marcus Hale, at the end");
    expect(text).toContain("Before it can be sent:\n- Matter.Name is empty.");
    expect(text).toContain("The rate is $450 for every hour our lawyers spend on [Matter.Name].");
  });

  it("says what a signer filled in once it's out, and lists only what's still open", () => {
    const signed = markupToDoc("# Letter\n\nInvoices come [[dropdown:client:Billing=Monthly|Quarterly]].\n\n[[checkbox:client]] I agree to email. [[text?:client:Middle name]] [[email:client]]\n\n[[signature:client]] [[date:client]]\n\n[[signature:firm]]");
    const [billing, box, middle, email, signature, date] = fieldsIn(signed);
    const out: BriefAgreement = {
      ...agreement,
      status: "viewed",
      content: signed,
      fields: fieldsIn(signed),
      recipients: [
        { name: "Marcus Hale", role: "signer", role_key: "client", status: "signed" },
        { name: "Dana Okafor", role: "signer", role_key: "firm", status: "pending" },
      ],
      values: [
        { field_id: billing!.id, kind: "dropdown", value: "Quarterly" },
        { field_id: box!.id, kind: "checkbox", value: "true" },
        { field_id: email!.id, kind: "email", value: "marcus@example.com" },
        { field_id: signature!.id, kind: "signature", value: "Marcus Hale" },
        { field_id: date!.id, kind: "date", value: "May 1, 2026" },
      ],
    };
    const brief = agreementBrief(out, steps, []);
    expect(brief).toContain("Invoices come Quarterly.");
    expect(brief).toContain("[ticked] I agree to email. [Middle name: left empty] [email given]");
    expect(brief).toContain("[signed by Marcus Hale] May 1, 2026");
    expect(brief.split("Fields still to fill in:\n")[1]!.split("\n\n")[0]).toBe("- Signature for Dana Okafor, at the end");
    expect(brief).not.toMatch(/@|a blank or a field/);
    expect(middle!.label).toBe("Middle name");

    const over = agreementBrief({ ...out, status: "completed", recipients: out.recipients.map((r) => ({ ...r, status: "signed" as const })) }, steps, []);
    expect(over).not.toMatch(/fill in:/);
    expect(over).toContain("[signed by Dana Okafor]");
    // Declined: nobody fills the rest in now, and what's empty still reads as empty.
    const refused = agreementBrief({ ...out, status: "declined" }, steps, []);
    expect(refused).not.toMatch(/fill in:/);
    expect(refused).toContain("[signature]");
  });

  it("never says a box was signed or initialled that its signer left empty", () => {
    const content = markupToDoc("# Letter\n\nYou give up a jury trial, if you initial here: [[initials?:client]]\n\n[[signature?:client:Second signature]]\n\n[[signature:client]]");
    const signed = fieldsIn(content)[2]!;
    for (const status of ["viewed", "completed", "declined"] as const) {
      const text = agreementBrief(
        { ...agreement, status, content, fields: fieldsIn(content), recipients: [{ name: "Marcus Hale", role: "signer", role_key: "client", status: "signed" }], values: [{ field_id: signed.id, kind: "signature", value: "Marcus Hale" }] },
        steps,
        [],
      );
      expect(text).toContain("if you initial here: [Initials: left empty]\n[Second signature: left empty]\n[signed by Marcus Hale]");
      expect(text).not.toContain("initialled by");
    }
  });

  it("carries no address, link or code", () => {
    const more = { ...agreement, recipients: agreement.recipients.map((r) => ({ ...r, email: "marcus@example.com", link_path: "/sign/secret" })) };
    const all = agreementBrief(more, steps, []);
    expect(all).not.toMatch(/@|\/sign\/|secret/);
    expect(all).not.toContain("Before it can be sent");
  });
});
