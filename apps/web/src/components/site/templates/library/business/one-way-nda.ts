export default String.raw`
slug: one-way-nda
title: *One-way* nondisclosure agreement
name: One-way nondisclosure agreement
also: unilateral NDA, one-sided NDA, confidentiality agreement, inventor NDA, NDA for contractors
use: You show something private to someone else, and they promise to keep it that way.
kind: contract
area: business
when: Only you are sharing: an idea with a factory, accounts with a buyer, a prototype with a tester.
not: You'll both share. Use the [mutual-nda].
not: You're hiring the person. Use the [employee-confidentiality-agreement].
sign: The person or company receiving the information has to sign. It's cleaner if both do. No witness or notary.
state: California | won't enforce a promise not to compete, and a nondisclosure agreement can't be used as one. This form has no such promise.
law: Notice that whistleblowers are protected | 18 U.S.C. § 1833(b) | https://www.law.cornell.edu/uscode/text/18/1833
law: What counts as a trade secret | 18 U.S.C. § 1839(3) | https://www.law.cornell.edu/uscode/text/18/1839
q: Investors won't sign my NDA. What do I do? | Most won't, because they hear similar ideas every week. Share what's needed to interest them, and keep the parts that make it work until they're serious.
q: Does an NDA stop someone from copying my idea? | It stops them from using what you told them. It doesn't stop someone who came up with it alone. For an invention, ask about a patent before you show it to anyone.
with: mutual-nda, independent-contractor-agreement, letter-of-intent
---
@ The two sides
discloser: Who's sharing | Fern Abbott
discloser_address: Their address | 61 Mill Lane, Asheville, NC 28801 | long
recipient: Who's receiving it | Caldwell Precision Molding, Inc.
recipient_address: The receiving side's address | 4000 Industrial Parkway, Greenville, SC 29607 | long
person? Who's receiving it is | *firm: A company | person: A person
@ The deal
date: Start date | 2027-02-08 | date
what: What's being shared | drawings, materials and test results for a folding garden trellis | long
purpose: What they may use it for | quote a price for making it | long | Finish the sentence: "The Recipient may use it only to…"
years? How long it must be kept private | two: Two years | *three: Three years | five: Five years
---
# Nondisclosure agreement
This agreement starts on {date}. **{discloser}** of {discloser_address} (the **"Owner"**) will share private information with **{recipient}** of {recipient_address} (the **"Recipient"**).
## What's private {#what}
a) **"Confidential Information"** is {what}, and anything else about the Owner's plans, products, methods, customers or money that the Owner shares and that a reasonable person would understand to be private. It counts in any form, including what's said aloud or seen on a visit.
b) It doesn't include what the Recipient can show was public without their fault, was already known to them, came properly from someone else, or was worked out without using it.
> Name the thing itself in (a). "All information" is harder to enforce than "drawings for a folding garden trellis".
## What the Recipient may do with it {#use}
The Recipient may use the Confidential Information only to {purpose}. The Recipient won't:
a) use it for anything else, for themselves or for anyone else;
b) show it to anyone except employees and advisers who need it for that, and who must keep it private too;
c) copy, photograph, take apart or test what's been shared, beyond what that work needs; or
d) apply for a patent, trademark or other right based on it.
The Recipient answers for anyone they share it with, and will tell the Owner promptly if any of it gets out.
## When the law requires it {#compelled}
If a law or court order requires the Recipient to disclose something, they'll tell the Owner first, if they're allowed to, and disclose only what they must.
+whistleblower-notice
## Who owns it {#ownership}
Everything shared stays the Owner's. This agreement gives the Recipient no license, and doesn't oblige either side to make any other deal.
## How long it lasts {#term}
a) The Recipient's duties last {years=two:two}{years=three:three}{years=five:five} years from the last time something is shared. For a trade secret, they last as long as it stays one.
b) When the Owner asks, the Recipient will return or destroy everything, including copies and samples, within 10 days, and confirm it in writing.
> Ask for things back when talks end. It's a natural moment, and it shows you treated them as secret, which the law on trade secrets asks for.
## If it's broken {#remedies}
Money may not repair the harm from a leak. The Owner may ask a court for an order to stop one, as well as for damages.
+law North Carolina | the state courts in Buncombe County, North Carolina
+general
+sign owner | {discloser}
[person=firm] +sign recipient | {recipient} | by
[person=person] +sign recipient | {recipient}
`;
