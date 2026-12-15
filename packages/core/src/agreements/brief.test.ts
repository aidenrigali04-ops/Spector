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

  it("carries no address, link or code", () => {
    const more = { ...agreement, recipients: agreement.recipients.map((r) => ({ ...r, email: "marcus@example.com", link_path: "/sign/secret" })) };
    const all = agreementBrief(more, steps, []);
    expect(all).not.toMatch(/@|\/sign\/|secret/);
    expect(all).not.toContain("Before it can be sent");
  });
});
