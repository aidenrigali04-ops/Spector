export default String.raw`
slug: non-circumvention-agreement
title: *Non-circumvention* agreement
name: Non-circumvention agreement
also: NCNDA, non circumvention NDA, don't go around me agreement, broker protection agreement, non-circumvent agreement, introduction protection agreement
use: Stops someone you introduce to your contacts from cutting you out and dealing with them alone.
kind: contract
area: business
when: You're about to introduce a buyer, a factory or an investor, and your pay depends on staying in the middle.
not: You only need to protect secrets. Use the [mutual-nda].
not: You've agreed on a fee for each customer you send. Use the [referral-agreement].
sign: Both sides, **before you say the name**.
state: California | cancels most promises not to do business with someone. A short list of names, and a fee in place of a ban, stands a better chance.
state: Real estate, loans and investments | in most states nobody can collect a fee for these introductions without a license.
law: California's limits | Cal. Bus. & Prof. Code § 16600 | https://california.public.law/codes/business_and_professions_code_section_16600
law: Being paid for finding investors | 15 U.S.C. § 78o | https://www.law.cornell.edu/uscode/text/15/78o
q: Will a court enforce it? | It depends on how narrow it is. Named contacts, one kind of deal and a year or two: often. "Anyone we ever mention, forever": hardly ever.
q: What if they already knew my contact? | Then the contact shouldn't be on the list. This gives each side five days to say so.
q: What do I get if they go around me? | Here, the fee you'd have earned. That's easier to prove than what you lost.
with: mutual-nda, referral-agreement, joint-venture-agreement, sales-representative-agreement
---
@ Who
one: First side | Meridian Sourcing, LLC
two: Second side | Halcyon Home Goods, Inc.
date: Date | 2027-02-15 | date
@ The deal
deal: What you may do together | buying ceramic tableware from factories in Portugal
list: Contacts the first side will introduce | Olaria Vale do Mondego, of Coimbra\nCeramica Rio Azul, of Aveiro | lines
theirs: Contacts the second side will introduce, or "none yet" | none yet | long
@ The promise
months: How long it lasts, in months | 24 | number
fee: What's owed if someone goes around the other | 5 percent of everything paid under the deal in its first two years | long
---
# Non-circumvention agreement
**{one}** and **{two}** may work together on {deal} (the **"Deal"**). To do that, each will introduce the other to people it knows. This is dated {date}.
## The contacts {#contacts}
a) A **"Contact"** is someone on this list, or added later by email that names them:
- {list}
b) Contacts introduced by {two}: {theirs}.
c) **If you already know a Contact,** say so within 5 days, with something that shows it. Then they come off the list.
> Update the list every time. A judge can protect a name on a list. Nobody can protect "all our relationships".
## The promise {#promise}
a) For **{months} months** from the day a Contact is introduced, neither side does the Deal with that Contact without the one who introduced them, unless that side agrees in writing.
b) That covers doing it through a partner, a relative or another company.
c) It doesn't stop anyone from other business with the Contact that has nothing to do with the Deal, or from dealing with people who aren't on the list.
## If someone goes around {#around}
a) The side that breaks this pays the other **{fee}**. Both agree that this is a fair estimate of what the other would have earned, and isn't a punishment.
b) It sends the papers that show the amount, within 30 days after being asked.
> Pick a number close to what you'd really earn. A huge one looks like a penalty, and a judge can throw it out.
## Private information {#private}
What each learns about the other's prices, contacts and plans stays private for the same time, and two years after. This doesn't cover what's public, what the side already knew, or what the law makes it share.
## What this isn't {#not}
Neither side has to go ahead with the Deal, or work only with the other. Neither can sign anything for the other. Anyone who needs a license to be paid for an introduction has one.
+law New York | the state and federal courts in New York County, New York
+general
+sign first_side | {one} | by
+sign second_side | {two} | by
`;
