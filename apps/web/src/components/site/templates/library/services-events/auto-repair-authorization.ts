export default String.raw`
slug: auto-repair-authorization
title: *Car repair* authorization
name: Auto repair authorization form
also: repair order form, mechanic work order, auto repair estimate form, vehicle repair authorization, body shop authorization, repair shop contract
use: The customer says yes to a price in writing, and nothing more gets done without another yes.
kind: form
area: business
when: You run a repair or body shop, or fix cars in people's driveways for pay.
not: The work is finished and wrong. Use the [refund-demand].
sign: The customer, before anyone picks up a wrench.
state: California | needs a written estimate and the customer's yes before any work, and another yes before going over it.
state: Many other states | have the same kind of rule above a certain price, and make shops offer you the old parts.
state: Not paid? | Most states let a shop keep the car until it is, and sell it after notices. Do more than you were allowed to, and you can lose that right.
law: One state's rule on estimates | Cal. Bus. & Prof. Code § 9884.9 | https://california.public.law/codes/business_and_professions_code_section_9884.9
law: Your warranty survives an independent shop | 15 U.S.C. § 2302(c) | https://www.law.cornell.edu/uscode/text/15/2302
q: What if they find something worse? | They stop and call. Write down who said yes, when, and to how much.
q: Can I ask for used parts? | Yes, and the bill should say so. Used and rebuilt parts must never be a surprise.
with: vehicle-bill-of-sale, refund-demand, handyman-agreement
---
@ The shop
shop: Shop | Fourth Gear Auto
where: Address, phone and license | 2900 San Pablo Avenue, Oakland, CA 94608, (555) 010-0146, ARD no. 00291844
tech: Who wrote this up | Lupe Marin
date: Date | 2027-06-15 | date
@ The customer and the car
who: Customer | Hollis Trent
reach: Best phone, and whether texts are fine | (555) 010-0147, texts are fine
car: Year, make and model | 2014 Honda Accord
plate: License plate and miles | 7ABC214, 131,870 miles
says: What the customer says is wrong | It grinds when braking downhill, worse when it's wet. | long
@ The estimate
work: Each repair, with parts, hours and price | Front brake pads and rotors, new: parts $214, 1.8 hours, total $448\nBrake fluid flush: parts $18, 0.7 hours, total $109 | lines
rate: Hourly rate | 130 | money
total: Total, with tax | 577 | money
done: Ready by | 2027-06-17 | date
@ The rules
over: Call before going over by more than | 0 | money
good: The repair is guaranteed for | 12 months or 12,000 miles
store: Storage after notice, for each day | 40 | money
---
^ **Repair authorization**
^ {shop}
^ {where}
|| The job | Details
| Customer | {who}
| Phone | {reach}
| Vehicle | {car}
| Plate and miles | {plate}
| Written up by | {tech}, {date}
### What the customer says
{says}
### The estimate
- {work}
Labor is {rate} an hour. **Total, with tax: {total}.** Ready by {done}.
> Describe the part: new, rebuilt or used, and who made it. "Brakes, $577" isn't an estimate.
### What I'm agreeing to
[] Do this work, for this price.
[] Only find out what's wrong, for up to $__________, and then call me.
**If it's going to cost more than the total above by over {over}, stop and ask me first.** I can say yes by phone, text or email, and the shop writes down the time, the amount and who I talked to.
### My old parts
[] I want them back. [] Please recycle them.
Some parts go back to the maker, and then I can look at them first.
### The rules here
- You can drive my car to test it. While it's here, you're responsible for it.
- I've taken out my things, and you aren't responsible for what I left behind, unless you were careless.
- I pay when I pick it up. If I don't come within 5 days after you tell me that it's ready, storage costs {store} a day.
- **The repair is guaranteed for {good}**, parts and labor. That doesn't cover parts that I brought.
- If I say no to something that you think isn't safe, you can write that down, and I'll sign it.
### More work, if there is any
|| Date and time | What was found | New total | Who said yes, and how
| ____________ | ____________ | ____________ | ____________
| ____________ | ____________ | ____________ | ____________
### My signature
I've read this, and I got a copy.
+sign customer | {who}
`;
