export default String.raw`
slug: lemon-law-letter
title: Your new car is a *lemon*
name: Lemon law letter to the manufacturer
also: lemon law demand letter, final repair attempt letter, letter to car manufacturer, buyback request letter, defective vehicle letter, new car keeps breaking down letter
use: Gives a carmaker formal notice of a defect it hasn't fixed, which most lemon laws want before a refund.
kind: letter
area: litigation
when: A new car, truck or motorcycle has gone back for the same fault again and again.
not: You bought it used from a private person. Most lemon laws don't cover that, but a dealer's promises may. Start with the [refund-demand].
sign: Whoever owns or leases it. Send it to the manufacturer, not only to the dealer.
state: Florida | after three tries at the same fault, or 15 days in the shop, write to the manufacturer by registered or express mail. It then gets one last chance to fix it.
state: California | the law leans your way after four tries at one fault, two for something that could kill or badly hurt someone, or more than 30 days in the shop, in the first 18 months or 18,000 miles.
state: Every state | has its own count, time limit and address. Search for your state's name and "lemon law," and look in the warranty booklet.
law: Florida: notice and the last chance to repair | Fla. Stat. § 681.104 | https://m.flsenate.gov/Statutes/681.104
law: California: how many tries are enough | Cal. Civ. Code § 1793.22 | https://california.public.law/codes/civil_code_section_1793.22
law: New York | N.Y. Gen. Bus. Law § 198-a | https://newyork.public.law/laws/n.y._general_business_law_section_198-a
law: The federal warranty law, which can make them pay your lawyer | 15 U.S.C. § 2310(d) | https://www.law.cornell.edu/uscode/text/15/2310
q: Do I need a lawyer? | Often you can get one for nothing. Most lemon laws, and the federal warranty law, make the manufacturer pay your lawyer if you win.
q: Do I keep making the payments? | Yes. Stopping hurts your credit and your case. A refund usually covers what you've paid.
q: Can I have a new car instead? | In most states you, not the maker, choose between a refund and a replacement. A refund is usually less a small amount for the miles you drove.
with: refund-demand, vehicle-bill-of-sale, small-claims-statement, arbitration-opt-out
---
@ You
me: Your name, address and phone | Raymond Osei\n6120 Citrus Park Lane\nTampa, FL 33625\n(555) 010-0137 | lines
signer: Who signs | Raymond Osei
date: Date | 2027-09-07 | date
@ The manufacturer
to: Name, and the address in your warranty booklet | Halden Motors of America\nCustomer Relations\n500 Assembly Drive\nDearborn, MI 48126 | lines
@ The car
car: Year, make and model | 2027 Halden Ridge 4x4
vin: Vehicle identification number (VIN) | 1HX4R27B8VT114520
bought: Day you got it | 2027-01-22 | date
dealer: Dealer | Bayfront Halden, Tampa
miles: Miles on it today | 9840 | number
@ The fault
fault: What's wrong | the engine cuts out without warning, sometimes at highway speed | long
safe? Could it hurt someone? | *yes: Yes | no: No
tries: Each visit for repair | March 4 to 6: "software update." It happened again on March 19.\nApril 12 to 17: fuel pump replaced. It happened again on May 2.\nJune 21 to July 2: wiring replaced. It happened again on August 14. | lines
times: Number of tries | 3 | number
days: Days in the shop, in all | 20 | number
@ What you want
want? What do you want in the end? | *refund: A refund | new: A replacement
last? Has the maker had its last chance to fix it? | *no: Not yet, this is the notice | yes: Yes, and it still isn't fixed
---
{me}
{date}
**By registered or certified mail**
{to}
**Notice of a defect that hasn't been fixed** // {car}, VIN {vin}
To whom it may concern:
I got this car new from {dealer} on {bought}. It now has {miles} miles on it, and it still has the same fault: {fault}.
[safe=yes] **This is dangerous.** Someone could be killed or badly hurt.
### What's been tried
1) {tries}
That makes **{times} tries, and {days} days in the shop.** Copies of the repair orders are enclosed.
> The repair orders are your whole case. If one says "no problem found," keep that one too: it counts as a try.
### What I'm asking
[last=no] Please treat this letter as the written notice that the lemon law asks for. Tell me within 10 days where and when you'll make your final repair. It has to be somewhere that I can reasonably get to.
[last=no] If that doesn't fix it, I want {want=refund:my money back, with taxes, fees and finance charges}{want=new:a replacement that I agree to}.
[last=yes] You've had your final chance, and the fault is still there. I want {want=refund:my money back, with taxes, fees and finance charges}{want=new:a replacement that I agree to}. Please tell me within 10 days how you'll do that.
I'm also relying on the written warranty and the federal Magnuson-Moss Warranty Act, 15 U.S.C. § 2301 and what follows. It lets a court order you to pay my lawyer's fees.
If your warranty has a program for settling disputes that I have to use first, send me its form.
> Check your warranty booklet for that program. In some states you have to go through it before you can sue.
Sincerely,
+sign me | {signer}
Enclosed: copies of the purchase papers and every repair order
`;
