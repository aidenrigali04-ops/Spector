export default String.raw`
slug: lien-waiver
title: *Lien waiver* for a payment
name: Lien waiver
also: mechanics lien waiver, conditional lien waiver, unconditional lien release, partial lien waiver, final lien waiver, construction lien release
use: A contractor or supplier gives up its claim on a property for work it's been paid for.
kind: form
area: real-estate
when: You're paying, or being paid, for work or materials on a building.
not: A lien has already been recorded with the county. You need a release of that lien, recorded in the same place.
sign: Whoever is being paid. Sign the unconditional kind only when the money is in the bank.
state: California, Texas, Arizona, Nevada, Florida, Georgia, Michigan, Utah and a few others | have their own forms, word for word. Use the state's form there, because another one may not count.
state: Texas, Mississippi, Wyoming | ask for a notary as well.
law: One state's form, in its own law | Fla. Stat. § 713.20 | https://m.flsenate.gov/Statutes/713.20
q: Conditional or unconditional? | Conditional means "this counts once your check clears". Unconditional means "this counts now". Give a conditional one with your invoice, and trade it for the other after the bank says yes.
q: Should a homeowner ask for these? | Yes, from the contractor and from everyone who sent you a notice about supplying the job. It's how you avoid paying twice.
with: home-improvement-contract, subcontractor-agreement, construction-change-order
---
@ The job
owner: Owner of the property | Lena Fischer
place: Property | 2905 Alder Court, Boise, ID 83702 | long
hired: Who hired you | Treasure Valley Kitchens, LLC
@ You
name: Your company | Bright Wire Electric, Inc.
did: What you did or supplied | electrical work for a kitchen remodel | long
date: Date | 2027-04-28 | date
@ The payment
when? When it counts | *cond: Only once the payment clears | now: Right now, because you've been paid
part? What it covers | *some: Work up to a date | all: The whole job, and this is the last payment
amount: Amount of the payment | 2945 | money
through: Work up to | 2027-04-25 | date
maker: Who's paying | Treasure Valley Kitchens, LLC
except: What it doesn't cover | $155 held back, and change order 2 for $380 | long
sender: Who signs, with their title | Carla Nuñez, president
---
^ **{when=cond:Conditional}{when=now:Unconditional} waiver and release on {part=some:progress}{part=all:final} payment**
**Property:** {place} // **Owner:** {owner} // **Hired by:** {hired} // **Claimant:** {name} // **Work or materials:** {did}
[when=now] ### Notice to the person signing
[when=now] **This document gives up your rights now, and says you've been paid for giving them up. It can be enforced against you if you sign it, even if you haven't been paid. If you haven't been paid, use the conditional form.**
[when=cond] ### Notice to the person signing
[when=cond] **This document gives up your lien and payment rights only once you've received the payment below. Nobody should rely on it until they have proof that you've been paid.**
> Don't change the bold part. In states with their own form, courts look for words like these.
### What's given up
{name} gives up any lien, stop payment notice and payment bond right it has on the property for {part=some:work done and materials supplied through **{through}**}{part=all:**all work done and materials supplied on this job**}.
{when=cond:This counts only when {name} has received {amount} from {maker} and the bank has paid it.}{when=now:{name} has received {amount} from {maker} for that work.}
### What isn't given up
This doesn't cover: {except}. {part=some:It also doesn't cover money held back, work done after that date, or extra work not yet paid for.}{part=all:It covers everything else.}
> List every open change order and the money held back. What isn't on this line is usually gone.
### Who's been paid
{name} has paid, or will pay out of this payment, everyone who worked for it or supplied it on this job for the work covered here.
**Date:** {date}
+sign claimant | {sender}
`;
