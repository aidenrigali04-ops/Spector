export default String.raw`
slug: insurance-appeal
title: Appeal a *denied* health claim
name: Health insurance appeal letter
also: insurance denial appeal letter, medical necessity appeal, prior authorization denial appeal, appeal letter to insurance company, claim denial letter, expedited appeal, external review request
use: Asks a health plan to reverse a denial, answers the reason it gave, and asks for the file behind the decision.
kind: letter
area: personal-injury
when: Your plan has refused to pay for care you've had, or to approve care that you need.
not: The bill itself is wrong. Use the [medical-bill-dispute].
sign: The patient, a parent, or someone the patient has named in writing.
state: Most plans | give you 180 days from the denial. After that comes a review by an outside doctor, who the plan has to obey.
state: Medicare and Medicaid | have forms and shorter deadlines of their own. Use the ones on your notice.
state: Your state's insurance department | can help you for free, and can tell you who runs the outside review.
law: How plans at work must handle appeals | 29 C.F.R. § 2560.503-1 | https://www.law.cornell.edu/cfr/text/29/2560.503-1
law: The right to an outside review | 45 C.F.R. § 147.136 | https://www.law.cornell.edu/cfr/text/45/147.136
law: Appeals inside the plan, step by step | HealthCare.gov, internal appeals | https://www.healthcare.gov/appeal-insurance-company-decision/internal-appeals/
law: Outside reviews, step by step | HealthCare.gov, external review | https://www.healthcare.gov/appeal-insurance-company-decision/external-review/
q: Is it worth the trouble? | Usually. Few people appeal, and a good share of those who do win something. A letter from your doctor helps more than anything that you can write.
q: I can't wait for weeks. Is there a faster way? | Yes. If waiting could seriously harm you, call and ask for an urgent appeal. They have to decide within 72 hours, and you can ask for the outside review at the same time.
q: Should I pay the bill meanwhile? | Tell the hospital that you're appealing, and ask it to hold the account. Most will.
with: medical-records-request, medical-bill-dispute, itemized-bill-request, claim-notice-letter
---
@ You and the plan
me: Your name and address | Joan Castellano\n409 Birch Lane\nMadison, WI 53703 | lines
signer: Who signs | Joan Castellano
date: Date | 2027-06-07 | date
to: The plan, and its address for appeals | Prairie State Health Plan\nAppeals Department\nP.O. Box 6100\nMadison, WI 53701 | lines | It's on the denial letter
member: Member number | PSH 4471 0098
claim: Claim or reference number | 27-118834
denied: Date of the denial | 2027-05-21 | date
@ The patient
who? Who is the patient? | *me: I am | other: Someone else
patient: The patient's name | Daniel Castellano
born: The patient's date of birth | 1961-02-09 | date
@ The care
care: What was refused | an MRI of the left knee, ordered by Dr. Paul Hendricks on May 14, 2027 | long
had? Has it happened yet? | *no: No, we're waiting for approval | yes: Yes, and they won't pay
urgent? Could waiting do serious harm? | *no: No | yes: Yes
harm: What could happen | The surgeon can't plan the operation without it, and the joint is losing movement every week. | long
@ Their reason, and your answer
said: The reason they gave, in their words | The service is not medically necessary because conservative treatment has not been tried.
why? What kind of reason is it? | *need: "Not medically necessary" | exp: "Experimental" | net: "Out of network" | rule: "Not covered," or a missed step
facts: Why that's wrong | Eight weeks of physical therapy, from March 1 to April 26, are in the enclosed notes.\nThe X-ray of April 30 couldn't explain the locking.\nDr. Hendricks writes that an MRI is the next step in every guideline he follows. | lines
proof: What you're enclosing | The denial letter\nA letter from Dr. Hendricks\nPhysical therapy notes, March 1 to April 26 | lines
---
{me}
{date}
[urgent=yes] **URGENT APPEAL: please decide within 72 hours**
**By fax and certified mail**
{to}
**Appeal of claim {claim}** // Member number {member} // Patient: {who=me:myself}{who=other:{patient}}, born {born}
To whom it may concern:
**I'm appealing your decision of {denied}.** You refused {had=no:to approve}{had=yes:to pay for} {care}. Please reverse it.
[urgent=yes] This can't wait. {harm} Please treat this as an urgent appeal.
> Give the claim number, the date and the word "appeal" in the first lines. That's what starts the clock.
### Why your reason is wrong
You wrote: "{said}"
1) {facts}
[why=need] Please have this decided by a doctor who works in the same field as mine, and who had no part in the first decision.
[why=exp] Please tell me which studies you relied on to call this experimental. My doctor's letter lists the ones that say otherwise.
[why=net] Nobody in your network could give this care within a reasonable time and distance. If you disagree, please give me the name of someone who can, and the first date they have.
[why=rule] Please quote the exact words of the plan that you're relying on, with the page number. If a step was missed, tell me how it can be fixed now.
### What I'm asking for
a) Approve {had=no:the care}{had=yes:the claim, and pay it at the right rate}.
b) If you don't, say why in writing, with the plan's exact words, and the name and field of the doctor who decided.
c) Send me, free of charge, everything in my file: notes, guidelines, and any report that you relied on.
If you say no again, I'll ask for the outside review that federal law gives me, and I'll write to the state insurance department.
> Ask your doctor to write two paragraphs in their own words. "In my opinion, this is medically necessary because" is the sentence to include.
Sincerely,
+sign me | {signer}
### Enclosed
- {proof}
`;
