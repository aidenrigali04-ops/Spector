export default String.raw`
slug: doula-agreement
title: *Doula* agreement
name: Doula agreement
also: birth doula contract, postpartum doula agreement, doula client contract, doula services contract, birth support agreement, end of life doula agreement
use: Says when your doula is on call, what they do and never do, who comes if they can't, and how it's all paid.
kind: contract
area: family
when: You're expecting and want someone steady beside you, or that's what you do for a living.
not: You need someone to deliver the baby. That's a midwife or a doctor, with a license and a different contract.
sign: The parent who's giving birth, and the doula. A partner can sign too.
state: No license | most states don't license doulas. A growing number pay for one through Medicaid, if the doula is registered.
state: Hospitals | set their own rules on how many people can be in the room. Ask yours early.
q: Does a doula take my partner's place? | No. A good one tells your partner where to press, when to eat, and when to nap.
q: What if I have a cesarean? | The doula stays with you as far as the hospital allows, and the price is the same, because the hours are.
with: caregiver-agreement, babysitting-agreement, health-care-proxy
---
@ The people
doula: Doula | Imani Fairweather
parent: Who's giving birth | Rosalie Kerr
partner: Who else will be there | Thomas Kerr
date: Date | 2027-03-01 | date
@ The birth
due: Due date | 2027-07-12 | date
where: Where you plan to give birth | Birchwood Birth Center, with Duluth General as the backup
weeks: On call starting at week | 38 | number
until: On call until week | 42 | number
@ The work
before: Visits before the birth | 3 | number
after: Visits after the birth | 2 | number
night? Nights at home afterward? | *no: No | yes: Yes
nights: How many nights, and the price of each | 6 nights, at $240 each
backup: Who comes if the doula can't | Greta Solheim, whom you'll meet by June 1
@ The money
price: Price | 1600 | money
hold: Paid now | 600 | money
rest: The rest is due | 2027-06-14 | date
---
# Doula agreement
**{parent}** (**"you"**) is expecting a baby around **{due}** and has asked **{doula}** (the **"Doula"**) to be there. {partner} will be there too. This is dated {date}.
## Before the birth {#before}
a) We'll meet {before} times. We'll talk about what you hope for, what worries you, and what you'd like to happen if plans change.
b) The Doula helps you put your wishes on one page, which you share with your doctor or midwife.
c) You can call or text any day. The Doula answers within a day, and faster close to the birth.
## The birth {#birth}
a) **The Doula is on call day and night from week {weeks} to week {until}**, stays within an hour and a half of you, and drinks no alcohol in that time.
b) Call when labor starts, or when you wonder whether it has. The Doula comes when you ask, normally within two hours, to your home or to {where}.
c) The Doula stays until about two hours after the birth. If labor goes past 16 hours, the backup may take a turn so that you always have someone who's rested.
d) If the birth is planned, or by cesarean, all of this still applies as far as the hospital allows.
> Ask the hospital two things now: how many people can be in the room, and whether the doula counts as one of them.
## What a doula does, and doesn't {#does}
a) The Doula helps with breathing, positions, massage and quiet, explains what's happening, and looks after your partner too.
b) **The Doula gives no medical care:** no exams, no medicine, no delivering babies. If you have bleeding, a bad headache, a fever, or the baby moves less, call your doctor or 911 first, and the Doula second.
c) The Doula doesn't decide for you, or speak for you to the staff, but can help you ask your questions.
## After the birth {#after}
a) The Doula visits {after} times in the first six weeks. We'll talk about the birth, feeding, sleep, and how you're really doing.
b) If you seem very low, frightened or unlike yourself, the Doula will say so, and help you find care that day.
[night=yes] c) The Doula also stays with you for {nights}.
## If the Doula can't come {#backup}
{backup} will come instead, at no extra cost. If neither comes, you get back half of the price, unless the baby came too quickly for anyone.
## Money {#money}
a) The price is **{price}**. You pay {hold} now, and the rest by {rest}.
b) If you change your mind before week {weeks}, the Doula keeps what's been paid and the visits still to come are canceled. After that, the full price is due, because the Doula has kept those weeks free.
c) **If your baby dies, or you lose the pregnancy**, you owe nothing more. The Doula will be there as much or as little as you want.
> It's hard to read that line, and harder to talk about money in that week. That's why it's here.
## Private {#private}
What happens in the room stays there. The Doula won't share your name, your story or a picture without your written yes, and will tell someone only if a person is in danger or the law says so.
+disputes Maryland | the state courts in Montgomery County, Maryland
+general
+sign parent | {parent}
+sign doula | {doula}
`;
