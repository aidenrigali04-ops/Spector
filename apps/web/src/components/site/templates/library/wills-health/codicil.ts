export default String.raw`
slug: codicil
title: *Codicil* to a will
name: Codicil to a will
also: will amendment form, amendment to will, change executor in will, add to will, codicil form
use: Changes one or two things in a will you've already signed, and leaves the rest alone.
kind: will
area: estate-planning
when: You want a different executor or guardian, or to add or take back a gift.
not: You're changing who gets most of what you own, or you've had a divorce or a baby. Sign a new [last-will].
sign: Exactly like the will: in ink, in front of two adults who get nothing. A notary spares them a trip to court.
state: Louisiana | wants a codicil signed the way its wills are, with a notary and two witnesses.
state: Some states | accept a change written and signed wholly in your own hand. Many don't, so have it witnessed.
law: A codicil is signed like a will | Fla. Stat. § 732.502(5) | https://m.flsenate.gov/Statutes/732.502
law: How a will is canceled by writing | Fla. Stat. § 732.505 | https://m.flsenate.gov/Statutes/732.505
q: Codicil or new will? | If the change fits in one sentence, a codicil is fine. After a second codicil, sign a new will. People lose pages, and then families argue about what was on them.
q: Where do I keep it? | With the original will, but don't staple it. Pulled staples make a court ask what's missing.
with: last-will, revoke-power-of-attorney
---
@ You and your will
me: Your full legal name | Margaret Ann Doyle
home: City, county and state where you live | Asheville, Buncombe County, North Carolina
willdate: Date of the will you're changing | 2027-02-19 | date
nth? This is | *first: The first codicil | second: The second codicil
date: Date you'll sign this | 2028-06-02 | date
@ The change
change? What you're changing | *exec: The executor | guard: The guardian | add: Adding a gift | drop: Taking back a gift | other: Something else
exec: New executor | my cousin, Laura Pike, of Raleigh, North Carolina
guard: New guardian | my cousin, Laura Pike
gift: Gift to add | $5,000 to my godson, Sam Adeyemi
gone: Gift to take back | $2,500 to the Asheville Humane Society
other: The change, in your own words | In the part called "Young people", the age is 21 instead of 25. | long
part: Part of the will it changes | the part called "Executor"
---
# {nth=first:First}{nth=second:Second} codicil to the will of {me}
I, **{me}**, of {home}, declare that this is a codicil to my will dated {willdate}. I'm an adult, I'm of sound mind, and nobody is making me do this.
> The date matters. If you've signed more than one will, this must point to the last one.
## What changes {#change}
[change=exec] I name **{exec}** as Executor in place of the person first named in {part}. Everything my will says about the Executor applies to them, bond included.
[change=guard] I name **{guard}** as guardian of my children under 18, in place of the person first named in {part}.
[change=add] I add this gift: {gift}, if that person is living when I die. It comes out before everything else is divided.
[change=drop] I take back this gift, which was in {part}: {gone}. It becomes part of everything else.
[change=other] I change {part} like this: {other}
## What doesn't {#same}
[nth=first] a) Everything else in my will stays as it is, and I confirm it.
[nth=second] a) Everything else in my will and in my first codicil stays as it is, and I confirm it.
b) If this codicil and the will disagree, this codicil counts.
c) If this codicil isn't valid for some reason, my will still stands without it.
### My signature
I'm signing this codicil on {date}.
+sign testator | {me}
### Witnesses
On the date above, {me} told us that this is a codicil to {me}'s will and signed it in front of us. We signed as witnesses in front of {me} and of each other. We're adults, we get nothing from the will or this codicil, and {me} seemed to us to be of sound mind and acting freely.
+witness 2
> They don't have to be the same two people who witnessed the will.
### Sworn statement
Each of us, {me} and the two witnesses, swears that everything above about the signing of this codicil is true.
+oath {me} and by both witnesses
`;
