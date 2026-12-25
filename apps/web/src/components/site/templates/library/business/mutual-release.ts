export default String.raw`
slug: mutual-release
title: *Mutual* release
name: Mutual release
also: release of liability, waiver of claims, mutual release and waiver, walk away agreement, general release
use: Both sides let go of every claim against each other, and walk away even.
kind: contract
area: business
when: A deal, job or partnership ended badly, nobody wants to sue, and you'd like that in writing.
not: One side is paying the other. Use the [settlement-agreement].
not: It's about an injury at an activity you haven't done yet. Use the [activity-waiver].
sign: Both sides sign. If one is a company, its owner may want to be covered by name too.
state: California | keeps claims you don't know about alive unless you give them up in particular words. If California law applies, add the words of Civil Code section 1542.
law: Rights an employee can't sign away casually | 29 U.S.C. § 626(f) | https://www.law.cornell.edu/uscode/text/29/626
q: Does a release have to be paid for? | Each side has to get something. Here, each gets the other's release, and that's enough.
q: Can I release someone from everything, forever? | From everything up to today, yes. A release of things that haven't happened yet is another matter, and courts often won't enforce it.
with: settlement-agreement, termination-letter, contract-amendment
---
@ The two sides
a: First side | Copperline Studio, LLC
b: Second side | Marsh & Wren Outfitters, Inc.
date: Date | 2027-06-30 | date
@ What's ending
about: What it's about | the spring catalog and online store project under a statement of work dated February 15, 2027 | long
wide? They let go of | *this: Claims about this only | all: Every claim of any kind, up to today
still: Anything that still has to be done | Copperline will send the final files, and Marsh & Wren will return the sample books, by July 9, 2027. | long
kind? Speaking about each other | *yes: Both agree to say nothing false or insulting | no: Leave it out
---
# Mutual release
On {date}, {a} and {b} agree to let go of their claims against each other. This is about {about} (the **"Matter"**).
## What's still to be done {#remaining}
{still} Apart from that, neither owes the other anything.
> If money or property still has to move, put a date on it. A release signed first is hard to take back.
## The release {#release}
a) Each side releases the other, and the other's owners, officers, employees, insurers and successors, from {wide=this:every claim, known or unknown, that comes from the Matter}{wide=all:every claim of any kind, known or unknown, from the beginning of their dealings up to today, including those that come from the Matter}.
b) Each understands that it may be giving up claims it doesn't know about, and does so on purpose.
c) This doesn't cover the promises in this agreement, anything that happens after today, or a claim the law doesn't let someone give up.
> {wide=this:Limited to one project. Anything else between you stays as it was.}{wide=all:As broad as it gets. Think for a minute about whether there's anything else: a loan, a warranty, a shared account.}
## No claims pending {#none}
Neither side has started a lawsuit or complaint against the other about this, or handed its claims to anyone else. Neither will start one about anything released here.
## No one admits anything {#no-admission}
Signing this doesn't mean either side did anything wrong.
[kind=yes] ## Speaking about each other {#speaking}
Neither side will say anything false or insulting about the other to anyone. This doesn't stop anyone from telling the truth to a court, a government agency or a lawyer, or from leaving an honest review where the law protects one.
## Signing freely {#freely}
Each side has read this, has had the chance to ask a lawyer about it, and is signing because it wants to.
+law Maine | the state courts in Cumberland County, Maine
+general
+sign first_side | {a} | by
+sign second_side | {b} | by
`;
