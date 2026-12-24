export default String.raw`
slug: horse-boarding
title: *Horse boarding* agreement
name: Horse boarding agreement
also: horse stable agreement, stall rental agreement horse, pasture boarding contract, equine boarding contract, livery agreement, full board horse contract
use: Says what the barn feeds, cleans and watches, what the owner pays for, and who calls the vet at 2 a.m.
kind: contract
area: business
when: Your horse lives at someone else's barn, or other people's horses live at yours.
not: Someone else will ride the horse. Add the [horse-lease]. For cattle on a field, use the [grazing-lease].
sign: The barn and the horse's owner, before the trailer arrives.
state: The barn's lien | in most states a barn can keep, and in the end sell, a horse whose board isn't paid. It has to follow the steps exactly.
state: The warning | most states want their own sentence in the contract and on a sign. The one here is yours to choose.
law: Colorado's horse law | Colo. Rev. Stat. § 13-21-119 | https://colorado.public.law/statutes/crs_13-21-119
law: Florida's horse law | Fla. Stat. § 773.04 | https://m.flsenate.gov/Statutes/773.04
q: Who has to insure the horse? | The owner. The barn's policy covers the barn. Ask the barn whether it has "care, custody or control" coverage, for horses that aren't its own.
q: What's the most useful thing to agree on? | How much the barn may spend on a vet when nobody answers the phone, and whether it may say yes to surgery.
with: horse-lease, riding-lesson-release, horse-sale, grazing-lease
---
@ The people
barn: Barn | Windrow Stables, LLC
barn_at: Address and phone | 4400 County Line Road, Ocala, FL 34482, (555) 010-0106
owner: Owner | Claire Beaumont
reach: Owner's phone, and a second contact | (555) 010-0107, or Peter Beaumont, (555) 010-0108
date: Date | 2027-04-01 | date
@ The horse
horse: Name, breed, sex, age and color | Juniper, quarter horse mare, 11, buckskin
chip: Microchip, tattoo or markings | microchip 985113004418822, white sock on the left hind
worth: What the horse is worth | 9000 | money
know: Habits, allergies and old injuries | Cribs. Had colic in 2024. Kicks when other horses come near her food. | long
coggins: Date of the last Coggins test | 2027-02-11 | date
@ The board
where? Where the horse lives | *stall: A stall, with turnout every day | field: A field with shelter
does: What's included | Hay four times a day and grain twice, as listed on her card\nFresh water, and a clean stall every day\nTurnout for at least six hours, unless the weather is dangerous\nBlankets on and off\nHolding her for the vet and the farrier | lines
extra: What costs extra | Medicine or hand walking: $10 a day\nTrailer parking: $25 a month | lines
price: Price a month | 725 | money
late: Late charge after the 5th | 35 | money
@ Vet care
vet: Vet and phone | Marion Equine, (555) 010-0109
max: Emergency care without asking, up to | 1500 | money
cut? If nobody can be reached, colic surgery | *no: No surgery | yes: Yes, if the vet advises it
---
# Horse boarding agreement
**{barn}** (the **"Barn"**), at {barn_at}, will board **{horse}** (the **"Horse"**), {chip}, for **{owner}** (the **"Owner"**), from {date}, month to month.
## The care {#care}
a) The Horse lives in {where=stall:a stall, with turnout every day}{where=field:a field with shelter, grass or hay, and water}. Board includes:
- {does}
b) These cost extra:
- {extra}
c) The Barn looks at the Horse at least twice a day, and takes the care that a sensible horse owner would.
d) The Barn should know: {know}
e) The Barn can change hay, grain or fields when it has to, and tells the Owner.
> Read the feed card out loud with the barn manager. Most fights at barns are about hay.
## What the Owner does {#owner}
a) Shows a negative Coggins test (the last one was on {coggins}) and proof of shots, and keeps both up to date.
b) Pays for the vet, the farrier every six to eight weeks, the dentist and worming. If the Owner forgets, the Barn can arrange it and add the cost.
c) Keeps the Barn's rules: gates closed, no smoking, a helmet for anyone under 18 and for every jump, and a signed release for every visitor who rides.
d) Insures the Horse, or accepts the risk of not doing so.
## If the Horse is ill or hurt {#vet}
a) The Barn calls the Owner first, at {reach}, and then **{vet}**.
b) If nobody answers, the Barn can agree to care of up to **{max}** for the Owner, who pays for it.
c) Without an answer: {cut=no:**no colic surgery.** The Barn follows the vet's advice, up to and including putting the Horse down to end suffering.}{cut=yes:**the Barn may agree to surgery** if the vet advises it, and to putting the Horse down if the vet says that nothing else is kind.}
> Decide this today, with the vet's prices in front of you. Surgery can cost more than the horse did, and the decision takes minutes.
## Money {#money}
a) Board is **{price} a month**, due on the 1st. After the 5th, there's a charge of {late}.
b) The Barn can change the price with 30 days' notice.
c) If board is 60 days late, the Barn can use the lien that the law gives it. That means that it can keep the Horse and, after the notices that the law requires, sell it. For this, the Horse is worth {worth}.
## Risk {#risk}
a) Horses are strong, quick and easily frightened. They get hurt, and they hurt people. The Owner accepts the ordinary risks of having and riding one.
b) The Barn pays for harm that comes from its own carelessness, and not for illness, accidents, theft, fire or storms that care couldn't have prevented.
c) The Owner pays for harm that the Horse does to people, horses and fences, unless the Barn was careless.
+horse-warning
## Leaving {#leave}
Either side can end this with 30 days' written notice, or right away if a horse or a person isn't safe. The Horse leaves when the bill is paid. The Owner takes the tack, too.
+law Florida | the state courts in Marion County, Florida
+general
+sign owner | {owner}
+sign barn | {barn} | by
`;
