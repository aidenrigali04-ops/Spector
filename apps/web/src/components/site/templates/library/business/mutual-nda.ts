export default String.raw`
slug: mutual-nda
title: Mutual *nondisclosure* agreement
name: Mutual nondisclosure agreement
also: NDA, MNDA, two-way NDA, confidentiality agreement, secrecy agreement
use: Two sides will share private information, and each promises to keep the other's.
kind: contract
area: business
when: You're about to show each other something private: plans, prices, code, customers, designs.
when: You're talking about a deal, a partnership or a sale and nothing is signed yet.
not: Only one of you is sharing. Use the [one-way-nda].
not: You're hiring someone. Use the [employee-confidentiality-agreement], which carries the notice federal law asks for.
sign: Someone with the authority to sign for each side. No witness or notary.
state: California | won't enforce a promise not to compete, and a nondisclosure agreement can't be used as one. This form has no such promise.
law: Notice that whistleblowers are protected | 18 U.S.C. § 1833(b) | https://www.law.cornell.edu/uscode/text/18/1833
law: Harassment and assault can't be kept secret by an agreement signed beforehand | 42 U.S.C. § 19403 | https://www.law.cornell.edu/uscode/text/42/19403
law: Electronic signatures count | 15 U.S.C. § 7001 | https://www.law.cornell.edu/uscode/text/15/7001
q: Will an NDA hold up in court? | Usually, if it says what's private, gives a real reason for sharing it, and lasts a reasonable time. Courts throw out ones that try to make everything secret forever.
q: How long should it last? | Two to five years is common for business information. Trade secrets should stay protected for as long as they're secret, which this form does whichever you pick.
q: Does it need to be notarized? | No. A signature from someone who can sign for each side is enough, and it can be electronic.
with: one-way-nda, letter-of-intent, master-services-agreement
---
@ The two sides
a: First side | Northbeam Labs, Inc.
a_is: First side's state, type and address | a Delaware corporation at 410 Marsh Street, Wilmington, DE 19801 | long
b: Second side | Ortega Veterinary Group, LLC
b_is: Second side's state, type and address | a Texas limited liability company at 2210 Barton Springs Road, Austin, TX 78704 | long
@ The deal
date: Start date | 2027-01-15 | date
purpose: do what, exactly | decide whether to build a scheduling product for veterinary clinics together | long | Finish the sentence: "The parties are sharing information so that they can…"
@ How strict it is
marked? What counts as private | *any: Anything a reasonable person would treat as private | marked: Only what's marked or confirmed in writing
years? How long it must be kept private | two: Two years after this ends | three: Three years after this ends | *five: Five years after this ends
hire? A promise not to recruit each other's people | no: Leave it out | *yes: Yes, for a year
---
# Mutual nondisclosure agreement
This agreement starts on {date}. It is between **{a}**, {a_is}, and **{b}**, {b_is}. Each party may share information with the other, and each has the same duties.
> Use full legal names. If a company is signing, name the company, not the person who runs it.
## Why the parties are sharing {#purpose}
The parties are sharing information so that they can {purpose} (the **"Purpose"**). Neither may use what it learns for anything else.
> The most useful line here. A narrow purpose protects you, and a vague one invites an argument.
## What's confidential {#what}
[marked=any] a) **"Confidential Information"** is information one party or its advisers (the **"Discloser"**) shares with the other (the **"Recipient"**) for the Purpose, in any form, that is marked confidential or that a reasonable person would understand to be private. It includes business plans, prices, finances, customer and supplier details, designs, formulas, source code, and anything about a product that hasn't been announced.
[marked=marked] a) **"Confidential Information"** is information one party or its advisers (the **"Discloser"**) shares with the other (the **"Recipient"**) for the Purpose that is marked confidential when it's shared, or that is said to be confidential when shared aloud and is confirmed in writing within 30 days.
b) The fact that the parties are talking, and what they're talking about, is Confidential Information of both.
c) Confidential Information doesn't include anything the Recipient can show:
i) is public, or becomes public without the Recipient breaking this agreement;
i) it already had, free of any duty to keep it private;
i) it got from someone who was allowed to share it; or
i) it worked out on its own without using the Discloser's information.
> {marked=any:You don't have to stamp every page. If a sensible person would know it's private, it is.}{marked=marked:Stricter for whoever is sharing: forget to mark it, or to follow up a call in writing, and it isn't protected.}
## What each Recipient promises {#duties}
The Recipient will:
a) use the Discloser's Confidential Information only for the Purpose;
b) share it only with its employees, advisers, lenders and contractors who need it for the Purpose, have been told it's confidential, and must keep it private;
c) protect it as carefully as its own private information, and at least with reasonable care;
d) not take apart or test a sample, a device or software to learn how it works, unless the Discloser agrees in writing; and
e) tell the Discloser promptly if any of it gets out, and help get it back.
The Recipient answers for anyone it shares the information with.
> The heart of it. If you'll need to show the information to anyone else, an investor for instance, add them to (b).
## When the law requires disclosure {#compelled}
A Recipient may disclose what a law, court or regulator requires. If it's allowed to, it will tell the Discloser first, so the Discloser can object, and it will disclose only what it has to.
+whistleblower-notice
## Who owns it {#ownership}
Each Discloser keeps everything it owns. Sharing information gives the Recipient no license and no right to it, and the Discloser doesn't promise that it's complete or correct. Nothing here obliges either party to make a deal, or to stop talking to others about something similar.
[hire=yes] ## Each other's people {#people}
While the parties are talking and for one year after, neither will recruit an employee of the other whom it met through these talks. Advertising a job to the public, and hiring someone who answers, isn't recruiting.
> Some states limit even this. If neither side has asked for it, leave it out.
## How long it lasts {#term}
a) Either party may end this agreement by written notice. It ends by itself one year after it starts, unless the parties extend it in writing.
b) The duties to protect Confidential Information go on for {years=two:two}{years=three:three}{years=five:five} years after this agreement ends. For a trade secret, they go on for as long as it stays a trade secret.
c) When this agreement ends, or whenever the Discloser asks, the Recipient will return or destroy the Confidential Information it has. It may keep one copy if the law or its ordinary backups require it, and that copy stays protected.
> Two clocks: one for the talks, one for the secrets.
## If someone breaks it {#remedies}
Money may not repair the harm when a secret gets out. The Discloser may ask a court to stop a breach, or one that's about to happen, as well as asking for damages.
+law
+general
+sign first_side | {a} | by
+sign second_side | {b} | by
`;
