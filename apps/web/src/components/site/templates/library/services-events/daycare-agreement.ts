export default String.raw`
slug: daycare-agreement
title: *Daycare* agreement
name: Daycare agreement
also: childcare contract, home daycare contract, family child care agreement, daycare parent contract, preschool enrollment agreement, child care provider contract
use: Sets the hours, the fees, who may pick up, and when a feverish child stays home, before anyone cries at the door.
kind: contract
area: family
when: You look after other people's children in your home or center, or yours is about to start.
not: Someone comes to your house to look after your child. Use the [nanny-agreement] or the [babysitting-agreement].
sign: Every parent who has custody, and the provider.
state: Licenses | most states want one once you look after more than a few children who aren't yours. Parents can look up inspection reports.
state: Vaccines, ratios, sleep and medicine | each state has its own rules, and they win over this contract.
law: What's regulated, and how to check | Childcare.gov, Regulated child care | https://www.childcare.gov/consumer-education/regulated-child-care
law: The form with the provider's tax number | IRS, Form W-10 | https://www.irs.gov/forms-pubs/about-form-w-10
law: The credit that parents can claim | IRS, Form 2441 | https://www.irs.gov/forms-pubs/about-form-2441
q: Why do I pay when my child is out sick? | Because you're paying for the place, not the day. The teacher and the rent are there either way.
q: Can one parent stop the other from picking up? | Not without a court order. Give the provider a copy of any order on the first day.
with: babysitting-agreement, child-medical-consent, nanny-agreement, photo-release
---
@ The people
home: Provider | Little Lanterns Family Child Care
who: Who's in charge, and the license number | Marisol Vega, license no. FCC-55120
parents: Parents | Dana and Curtis Whitlow
child: Child, and date of birth | June Whitlow, born on March 2, 2025
date: Date | 2027-08-16 | date
@ The days
start: First day | 2027-08-30 | date
days: Days and hours | Monday to Thursday, 7:45 a.m. to 5:15 p.m.
closed: Days it's closed | Ten federal holidays\nThe week between Christmas and New Year\nFive days a year for training or vacation, with a month's notice | lines
@ The money
fee: Fee a week | 285 | money
due: Paid every | Monday, for that week
late: Late pickup, for each 10 minutes | 15 | money
hold: Deposit | 285 | money
leave: Weeks' notice to leave | 2 | number
@ The child
pick: Who may pick up, besides the parents | Grandmother: Joyce Whitlow, (555) 010-0121\nNeighbor: Sam Ortega, (555) 010-0122 | lines
allergy: Allergies, medicine and food | A mild egg allergy. No medicine. | long
sleep: Sleep, comfort and anything else | Naps at 12:30 with a stuffed rabbit called Mister. Afraid of hand dryers. | long
photos? Pictures | none: None | *parents: Only sent to the parents | wall: Also on the wall inside
---
# Daycare agreement
**{home}** (the **"Provider"**) will care for **{child}** (your **"Child"**). {who} is in charge. **{parents}** (**"you"**) agree to this on {date}.
## Days and hours {#days}
a) Your Child starts on {start}, and comes {days}.
b) We're closed on:
- {closed}
c) The fee stays the same in weeks with a closed day. If we have to close for another reason for more than two days, you don't pay for those.
## Money {#money}
a) The fee is **{fee} a week**, paid every {due}. It's due when your Child is ill or away too, because it holds the place.
b) You leave a deposit of {hold}. It pays for your last week.
c) After the end of your hours, each 10 minutes costs {late}. If nobody comes and we can't reach anyone for an hour, we have to call the authorities.
d) We'll give you a Form W-10 or a letter with our tax number each January, so that you can claim the child care credit.
> Late fees aren't a price list. Someone who's late every week needs different hours, so ask.
## Drop-off and pickup {#pickup}
a) You sign your Child in and out each day, with the time.
b) **We only let your Child go with you, or with someone on this list who shows an ID:**
- {pick}
c) A change needs a text from you that day. We won't keep a child from a parent unless we have a court order that says so.
d) If someone seems drunk or unsafe to drive, we'll offer to call a ride, and we'll call for help if we have to.
## When your Child is ill {#ill}
a) Please keep your Child home with a fever of 100.4 or more, vomiting, diarrhea, a rash nobody has explained, pink eye or lice, and until 24 hours after it's gone without medicine.
b) If it starts here, we call you, and you come within an hour.
c) We give medicine only with your written note, from the container it came in.
d) In an emergency we call 911 first, and then you. You agree that your Child can be treated.
## Caring for your Child {#care}
a) Food and allergies: {allergy}
b) Sleep and comfort: {sleep}
c) Babies always sleep on their backs, alone, in an empty crib.
d) We guide children with words, a change of place and a hug. **Nobody here ever hits, shames, or takes food away from a child.**
e) We know every adult who's in the home during the day, and all of them have passed a background check.
f) {photos=none:We don't take pictures.}{photos=parents:We take pictures only to send to you.}{photos=wall:We take pictures to send to you, and for the wall inside.} Nothing goes online.
g) **You can come in at any time, without calling first.**
> That last line is the one to look for in any daycare contract. If it isn't there, ask why.
## What we have to report {#report}
We're required by law to report it if we suspect that a child is being hurt or neglected.
## Leaving {#leave}
a) You can leave with {leave} weeks' notice, or by paying for those weeks.
b) We can end this with {leave} weeks' notice, or right away if someone isn't safe or a bill is two weeks late. We'll talk with you first.
+general
+sign parents | {parents}
+sign provider | {home} | by
`;
