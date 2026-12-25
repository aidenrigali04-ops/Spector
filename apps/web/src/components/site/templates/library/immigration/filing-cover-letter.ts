export default String.raw`
slug: filing-cover-letter
title: *Cover letter* for an immigration filing
name: Immigration filing cover letter
also: USCIS cover letter, I-130 cover letter, I-485 cover letter, cover letter for green card application, exhibit list immigration, N-400 cover letter
use: The top page of a package to USCIS: what's inside, in what order, and why it should be approved.
kind: letter
area: immigration
when: You're mailing a form to USCIS with evidence behind it.
not: You're filing online. Upload the evidence there, with clear file names.
sign: The person filing, or their lawyer with Form G-28.
state: Everywhere | this is federal. Check the address and the fee on the form's own page the day you mail it, because both change often.
law: How to put the package together | USCIS, Tips for filing forms by mail | https://www.uscis.gov/forms/filing-guidance/tips-for-filing-forms-by-mail
law: A text or an email when it arrives | USCIS, Form G-1145 | https://www.uscis.gov/g-1145
law: Forms, evidence and translations | 8 C.F.R. § 103.2 | https://www.law.cornell.edu/cfr/text/8/103.2
q: Should I send originals? | No, unless the instructions ask for one. USCIS may destroy an original that it didn't ask for.
q: Binders, tabs, photo albums? | None of them. Single-sided letter-size paper, no heavy staples, and your name on the back of each photo.
with: translation-certificate, relationship-affidavit, character-letter, immigration-records-request
---
@ Who's filing
me: Name and address | Daniel Whitcombe\n640 Balboa Street, Apartment 2\nSan Francisco, CA 94118 | lines
signer: Who signs | Daniel Whitcombe
reach: Phone and email | (555) 010-0179, d.whitcombe@mail.example
date: Date | 2027-05-17 | date
@ The filing
office: USCIS address for this form | USCIS\nAttn: I-130\nUse the lockbox address on the form's page | lines | Copy it from uscis.gov on the day you mail it
form: Form number and name | Form I-130, Petition for Alien Relative
new? What kind of filing | *new: A new filing | answer: An answer to a notice
receipt: Receipt number on the notice | IOE0912345678
who: Who it's for | my wife, Lin Mei Tan, born on September 3, 1991
ask: What you're asking for | that you approve the petition, so that she can get a green card through our marriage | long
@ What's inside
forms: Forms and payment, in this order | Form G-1450, Authorization for Credit Card Transactions\nForm G-1145, Request for e-Notification\nForm I-130, signed\nForm I-130A, signed | lines
who_we: Proof of who you are | Exhibit A: my U.S. passport\nExhibit B: my wife's passport and birth certificate, with a certified translation | lines
proof: Proof of the case | Exhibit C: our marriage certificate, June 14, 2025\nExhibit D: our lease, with both names, since August 2025\nExhibit E: statements of our joint account, 12 months\nExhibit F: 14 photographs, 2023 to 2027\nExhibit G: affidavits from Beatriz Salgado and Tom Whitcombe | lines
why: Why it should be approved, in a few sentences | We met in January 2023 and married on June 14, 2025. We've lived together ever since. We share a home, a bank account and a car, as Exhibits D to F show. Neither of us was married before. | long
---
{me}
{reach}
{date}
{office}
**{new=new:ORIGINAL SUBMISSION}{new=answer:RESPONSE TO NOTICE, receipt {receipt}} // {form} // For {who}**
Dear Officer:
I'm {new=new:filing {form}}{new=answer:answering your notice about {form}}, for {who}. I'm asking {ask}.
> USCIS asks you to mark the envelope and this letter with the kind of filing and the form number. {new=answer:Put the notice itself on top of everything, and send it all at once. You only get one answer.}{new=new:Do both, in large letters.}
### Why
{why}
> Tell the story in five sentences, and point to an exhibit for each fact. The officer has a few minutes, not an hour.
### What's enclosed
**Forms and payment**
- {forms}
**Who we are**
- {who_we}
**Proof**
- {proof}
Every document in another language has a full English translation, with the translator's certificate. The papers enclosed are copies. I can bring the originals to an interview.
If anything is missing, please tell me before you decide.
Sincerely,
+sign me | {signer}
`;
