export default String.raw`
slug: horse-sale
title: *Horse* bill of sale
name: Horse sale agreement
also: horse purchase agreement, equine sales contract, horse bill of sale as is, pony sale contract, horse trial agreement, equine purchase contract
use: Sells a horse with a vet check, a trial, and an honest list of what the seller knows.
kind: contract
area: business
when: Money and a horse are about to change places.
not: The rider only wants it for a season. Use the [horse-lease].
sign: Both, before the trial or the vet check. Then again when the horse goes home.
state: Florida | every sale of a horse needs a written bill of sale, and an agent who works for both sides has to say so in writing.
state: California and Kentucky | have rules of their own on agents and commissions. In any state, ask who's being paid.
law: Florida's rule for selling horses | Fla. Admin. Code r. 5H-26.003 | https://www.law.cornell.edu/regulations/florida/Fla-Admin-Code-Ann-R-5H-26-003
law: When a sale has to be in writing: $500 or more | UCC § 2-201 | https://www.law.cornell.edu/ucc/2/2-201
q: Do I need my own vet? | Yes, one who has never treated this horse and doesn't work for the seller. The most expensive horse is the cheap one that you can't ride.
q: Why draw blood? | So that it can be tested if the calm horse from Saturday is a different horse on Monday. The lab keeps it for a few months.
with: horse-lease, horse-boarding, bill-of-sale, promissory-note
---
@ The people
seller: Seller | Harlan Duquesne
buyer: Buyer | Hana Sugimoto
agent: Agents, who they work for, and what they're paid | none
date: Date | 2027-10-09 | date
@ The horse
horse: Registered name, barn name and number | Sandhill Easy Does It, "Biscuit", AQHA no. 5880417
what: Breed, sex, color and date of birth | quarter horse gelding, palomino, born April 9, 2018
chip: Microchip, tattoo or markings | microchip 985113007719203, star and snip
@ The money
price: Price | 7500 | money
hold: Deposit | 750 | money
rest: The rest is due | 2027-10-23 | date
@ Before it's final
trial: Days to try the horse | 7 | number
vet: Vet check by | 2027-10-16 | date
@ What the seller knows
sound: Lameness, illness or surgery | An abscess in the right front, spring 2025, healed\nNo surgery\nNever had colic that we know of | lines
drugs: Medicine or injections in the last 60 days | none
vice: Bad habits | He's hard to catch, and he won't load in a two-horse trailer. | long
used: What the horse has done | Trail rides and beginner lessons for three years. He has never jumped. | long
as? After the sale | *asis: As is, except for what's written here | sound: The seller also promises that he's sound today
---
# Horse sale agreement
**{seller}** (the **"Seller"**) sells this horse (the **"Horse"**) to **{buyer}** (the **"Buyer"**). This is dated {date}.
|| The horse | Details
| Name and number | {horse}
| Breed, sex, color, born | {what}
| Microchip or markings | {chip}
Agents, and what they're paid: {agent}.
> "Who's getting a commission?" is a fair question, and in some states the law makes them answer it in writing.
## The price {#price}
a) The price is **{price}**. The Buyer pays {hold} now, and the rest by {rest}, when the Horse goes home.
b) While the deposit is held, the Seller won't sell the Horse to anyone else.
## Trying the horse {#trial}
a) The Buyer can keep and ride the Horse for **{trial} days**, and pays for its feed. The Buyer looks after it as if it were already theirs, and pays if it's hurt through carelessness.
b) The Buyer can have a vet examine it by **{vet}**, with x-rays and blood, at the Buyer's cost.
c) **If the Buyer says no in writing before the end of either, for any reason, the deposit comes back within 3 days.**
> Turn up an hour early on the first visit. You'll see whether it's hard to catch, and whether someone has already ridden the energy out of it.
## What the Seller says is true {#true}
a) The Seller owns the Horse, nobody else has a claim on it, and the papers match it.
b) Health, as far as the Seller knows:
- {sound}
c) Medicine or injections in the last 60 days: {drugs}.
d) Bad habits: {vice}
e) What it has done: {used}
f) The Horse has a negative Coggins test from the last 12 months.
## After the sale {#after}
[as=asis] a) **The Buyer takes the Horse as is.** The Seller promises what's written here, and nothing else: not that it will stay sound, win, or suit a child.
[as=sound] a) The Seller also promises that the Horse is sound at the walk, the trot and the canter on the day it goes home. For everything after that, the Buyer takes it as is.
b) If something in the list above turns out to be a lie, the Buyer can return the Horse within 30 days and get the price, the vet and the hauling paid back.
c) The risk, and the bills, become the Buyer's when the Horse steps onto the trailer. Then the Seller signs over the papers within 7 days.
+law Florida | the state courts in Marion County, Florida
+sign seller | {seller}
+sign buyer | {buyer}
### When the horse goes home
The price has been paid in full. The Horse left on ____________ at ________.
Seller: ______________________ // Buyer: ______________________
`;
