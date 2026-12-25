export default String.raw`
slug: beneficiary-receipt
title: *Receipt and release* from a beneficiary
name: Beneficiary receipt and release
also: receipt and release estate, estate distribution receipt, beneficiary release form, refunding agreement, final distribution receipt
use: An executor or trustee hands over an inheritance and gets a signed receipt that closes the matter.
kind: record
area: estate-planning
when: You're paying a beneficiary, in part or in full, and want proof they got it and agree with the numbers.
not: Someone disputes the numbers. Settle that first, or let the court approve your account.
sign: The beneficiary, in front of a notary. Send your account at least two weeks before you ask for it.
state: Some states | won't let you make a beneficiary sign a release to get what's already theirs. Ask for it; don't hold the money hostage.
state: New York, New Jersey, Pennsylvania and others | use this in place of a final court accounting. File it if your court asks for it.
law: An executor who pays others before the government can owe the difference | 31 U.S.C. § 3713 | https://www.law.cornell.edu/uscode/text/31/3713
law: How one state lets an executor go | Fla. Stat. § 733.901 | https://m.flsenate.gov/Statutes/733.901
q: Should I keep something back? | Often, yes. Hold a reserve for the last tax return and the last bills, and say in the letter when you'll release it.
q: I'm the beneficiary. Should I sign? | Read the account first and ask your questions. You're saying you've seen the numbers, and that you won't sue over them.
with: executor-letter, inheritance-disclaimer, living-trust
---
@ The estate or trust
estate: Estate or trust | Estate of Margaret Ann Doyle
court: Court and case number, if any | Buncombe County Superior Court, estate file 28 E 1147
exec: Executor or trustee | Ellen Marsh
@ The beneficiary
who: Beneficiary | Ruth Marsh
address: Beneficiary's address | 15 Alder Way, Boone, NC 28607 | long
right: Why they inherit | a gift in the will dated February 19, 2027
@ What they're getting
part? This payment is | part: One of several | *all: Everything they're due
sum: Money | 24600 | money
things: Things | a walnut upright piano and its bench | long
date: Date | 2029-03-30 | date
acct: Date of the account they've seen | 2029-03-12 | date
---
# Receipt and release
**{estate}**{court?:, {court}}
I'm **{who}**, of {address}. I inherit from this estate or trust because of {right}. **{exec}** is the executor or trustee.
## What I've received {#got}
a) On {date} I received {sum}{things?: and {things}}.
b) {part=all:That's everything I'm due.}{part=part:That's part of what I'm due. I keep my right to the rest.}
## What I've seen {#seen}
I got a written account dated {acct} that shows what came in, what was paid out, what the executor was paid and how my share was worked out. I've had at least two weeks to read it, and the chance to ask questions and to show it to a lawyer.
> A release signed without the numbers protects nobody. Attach the account.
## Release {#release}
a) I approve that account. I release {exec}, and the estate, from any claim about {part=all:how the estate was handled and about my share}{part=part:this payment and about what the account covers}.
b) This doesn't cover anything that was hidden from me, or done dishonestly.
[part=all] c) The court may close the case and discharge {exec} without telling me again.
## If too much was paid {#refund}
If a tax, a debt or a claim turns up later that the estate should have paid, or there was a mistake in the math, I'll return my fair part of it within 60 days of being asked, up to what I received.
> This is the promise executors care about most. A tax bill can arrive two years after the last check went out.
+sign beneficiary | {who}
+notary {who}
`;
