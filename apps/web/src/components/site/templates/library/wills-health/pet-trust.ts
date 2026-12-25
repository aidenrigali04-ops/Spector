export default String.raw`
slug: pet-trust
title: *Pet* trust
name: Pet trust
also: trust for a dog, trust for a cat, trust for a horse, animal care trust, parrot trust, pet care agreement after death
use: Leaves money and instructions for your animals, with one person to care for them and another to watch the money.
kind: record
area: estate-planning
when: You have a horse, a parrot, a tortoise, or any animal that may outlive you.
when: Your dog or cat needs care that costs real money.
not: You only want to name who takes the cat. A line in your [last-will] does that.
sign: You, in front of a notary, with two witnesses to be safe. The caregiver and the trustee sign to say yes.
state: Every state | now has a law about trusts for animals, but some cut the time or the amount. A judge can lower money that's plainly too much.
state: Animals born later | many laws cover only animals alive while you are. Name each one, and describe it.
law: One state's pet trust law | Fla. Stat. § 736.0408 | https://m.flsenate.gov/Statutes/736.0408
law: What a trust pays in tax, and who files | IRS, About Form 1041 | https://www.irs.gov/forms-pubs/about-form-1041
q: How much should I leave? | A year's food, vet bills and boarding, times the years your animal is likely to live, plus something for its last illness and for the caregiver.
q: Why two people? | One loves the animal and one counts the money. Each keeps the other honest.
q: Can I leave money to my dog? | Not directly. An animal can't own anything. That's what the trust is for.
with: last-will, living-trust, pet-custody-agreement, power-of-attorney
---
@ You
me: Your full legal name | Beatrice Lindqvist
home: City, county and state where you live | Lexington, Fayette County, Kentucky
date: Date of the trust | 2027-05-03 | date
@ Your animals
pets: Your animals | Hugo, a grey parrot, about 22 years old, leg band KLB 0417\nPepper, a spotted mare, born 2014, microchip 985 1411 0023 | lines
@ The people
care: Caregiver | Owen Farrell, of Lexington, Kentucky
care2: If the caregiver can't | Tansy Creek Farm Sanctuary, of Paris, Kentucky
trustee: Trustee, who looks after the money | Denise Farrow, of Louisville, Kentucky
vet: Veterinarian | Dr. Amit Rao, Bluegrass Equine and Exotic, (555) 010-0184
@ The money
sum: Money you're putting in | 60000 | money
source: Where it comes from | $1,000 today, and the rest from my life insurance policy with Pioneer Mutual when I die | long
month: Paid to the caregiver each month | 650 | money
bonus: Paid to the caregiver each year as thanks | 1200 | money
@ How they live
daily: Daily life | Hugo eats pellets, fresh greens and one walnut. He hates the dark, so leave a small light on.\nPepper lives outside with another horse, never alone, and has her feet done every six weeks.\nNeither is ever sold, bred, shown or used for research. | lines
end: When an animal is suffering | the veterinarian decides with the caregiver, and it happens at home, with someone they know | long
left: Who gets what's left | Tansy Creek Farm Sanctuary
---
# Pet trust
I, **{me}**, of {home}, create this trust on {date} to care for my animals (the **"Animals"**):
- {pets}
It also covers any animal I own when I die or become unable to care for it.
> Describe each one so well that a stranger could pick it out: age, markings, chip or band number. It stops someone swapping in another cat to keep the checks coming.
## When it starts {#start}
a) It starts when I die, or when I can't look after the Animals myself and a doctor or two people who know me say so in writing.
b) Until then I keep the Animals, and I can change or cancel this trust in writing at any time.
## The money {#money}
a) The trust holds {sum}: {source}.
b) **{trustee}** (the **"Trustee"**) keeps it in a separate, insured account.
c) Each month the Trustee pays the Caregiver {month} for food and care, and pays vets, boarding and transport directly. The Trustee can change the monthly amount as prices or needs change.
d) Each year the Trustee also pays the Caregiver {bonus} as thanks.
> Payments for care usually aren't income to the caregiver. The thank-you money is.
## The Caregiver {#caregiver}
a) **{care}** (the **"Caregiver"**) looks after the Animals. If that person can't, **{care2}** does.
b) On the first day, even before any paperwork, the Caregiver may go into my home, feed the Animals and take them somewhere safe. Until money arrives, the Trustee pays the Caregiver back.
c) The Caregiver may not sell the Animals, give them away or keep them apart from each other without the Trustee's yes.
## How they should live {#life}
a) Every day:
- {daily}
b) The vet is {vet}. The Animals see a vet at least once a year, and as soon as one seems ill.
c) At the end: {end}. Nobody may put an Animal down only because it's old, costly or in the way.
> A letter that tells their habits is worth more than any clause. Keep it with this trust, and update it.
## Checking on them {#check}
a) The Trustee visits the Animals at least twice a year, and may come at any reasonable time. The Caregiver sends pictures and a vet report every year.
b) If the Animals aren't cared for as this trust asks, the Trustee moves them to the next caregiver.
c) Any person I name, and anyone who cares about the Animals' welfare, may ask a court to enforce this trust.
## The end {#end}
a) The trust ends when the last Animal has died. The Trustee then pays the last bills and gives what's left to {left}.
b) That organization or person has no say in the Animals' care before then.
> Don't let the caregiver inherit what's left. It rewards a short life.
c) If a judge finds that the money is more than the Animals need, the extra goes the same way.
## The rest {#rest}
The Trustee needs no bond, may be paid what's reasonable, and can name a replacement in writing. If the law limits how long this trust can last, it lasts as long as the law allows, and the Trustee then gives the Animals and the money to the Caregiver to carry on.
### The person creating this trust
+sign owner | {me}
### We've read this and say yes
+sign trustee | {trustee}
+sign caregiver | {care}
+witness 2
+notary {me}
`;
