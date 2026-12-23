export default String.raw`
slug: medical-bill-dispute
title: Dispute a *medical bill*
name: Medical bill dispute letter
also: surprise medical bill letter, No Surprises Act dispute letter, balance billing letter, hospital bill error letter, good faith estimate dispute, incorrect medical bill letter
use: Tells a hospital or doctor exactly what's wrong with a bill, and which federal rule stops them from charging it.
kind: letter
area: bankruptcy
when: You've been charged for care you didn't get, by a doctor you didn't choose, or far more than the estimate.
not: You only have a total, and no details. Send the [itemized-bill-request] first. If your insurer said no, use the [insurance-appeal].
sign: The patient, or whoever got the bill.
state: Emergencies | an emergency room can't charge you out-of-network prices, wherever you go. Ground ambulances aren't covered by the federal rule.
state: No insurance | if the bill is $400 or more over your good faith estimate, a federal reviewer can decide the price. You have 120 days from the first bill, and it costs $25.
state: Many states | have rules of their own on top, some of them for ambulances.
law: No surprise bills | 42 U.S.C. § 300gg-111 | https://www.law.cornell.edu/uscode/text/42/300gg-111
law: $400 over the estimate | 45 C.F.R. § 149.620 | https://www.law.cornell.edu/cfr/text/45/149.620
law: When a doctor can ask you to give up the protection | 45 C.F.R. § 149.420 | https://www.law.cornell.edu/cfr/text/45/149.420
law: How to dispute it with the government's reviewer | CMS, Dispute a medical bill | https://www.cms.gov/medical-bill-rights/help/dispute-a-bill
q: I signed something at the desk. Did I give up my rights? | Probably not. For emergencies, and for doctors you don't choose, such as the anesthesiologist, that signature doesn't count.
q: Should I pay the part that I agree with? | Yes, and say in the letter that it's only for that part. Don't write "paid in full."
q: It's already with a collector. Is it too late? | No. Send the [debt-validation-letter] to the collector within 30 days, and this letter to the hospital.
with: itemized-bill-request, insurance-appeal, debt-validation-letter, payment-plan
---
@ You
me: Your name and address | Alicia Moreno\n1177 Juniper Street\nTucson, AZ 85705 | lines
signer: Who signs | Alicia Moreno
date: Date | 2027-07-12 | date
@ The bill
to: Who sent it, and their billing address | Catalina Anesthesia Partners\nBilling Department\nP.O. Box 4410\nTucson, AZ 85702 | lines
account: Account number | 55-90817
patient: Patient's name | Alicia Moreno
seen: Date of the care | 2027-05-04 | date
billed: Date of the first bill | 2027-06-18 | date
amount: Amount they want | 2310 | money
@ What's wrong
why? What's wrong with it? | *net: It's an out-of-network surprise | est: It's far over the estimate | wrong: It has mistakes | ins: They didn't bill my insurance
where: Where it happened, and why you had no choice | Saint Brigid Hospital, which is in my plan's network. I never chose the anesthesiologist, and nobody told me that they weren't in the network. | long
plan: Your plan, and your member number | Saguaro Health, member number SH 90 4417
est: What the estimate said | 1450 | money
est_on: Date of the estimate | 2027-04-20 | date
errors: Each mistake | "Room, two days, $3,400": I went home the same day.\n"Blood test" is listed twice, at $214 each. | lines
fair: What you think you owe | 120 | money
fair_why: How you got to that | It's the share that my plan's statement of June 25 says I owe. | long
by: Answer by | 2027-08-11 | date
---
{me}
{date}
**By certified mail and email**
{to}
**Account {account}: I dispute this bill**
To whom it may concern:
In your first bill, dated {billed}, you asked for **{amount}** for {patient}'s care on {seen}. That's not right, and I dispute it.
### What's wrong
[why=net] This is a surprise bill. The care was at {where}
[why=net] The federal No Surprises Act doesn't let you charge me more than my in-network share for that (42 U.S.C. § 300gg-111). The rest is between you and my plan. My plan is {plan}.
[why=est] On {est_on} you gave me a good faith estimate of **{est}**. Your bill is more than $400 over it. Under 45 C.F.R. § 149.620, I can ask a federal reviewer to set the price, and I will if we can't agree.
[why=est] > You have 120 days from the first bill to ask for the review. Once you've asked, they can't send the bill to a collector while it's being decided.
[why=wrong] The bill has mistakes:
[why=wrong] - {errors}
[why=ins] I had insurance on that day, and you should have billed it first. My plan is {plan}. If you've missed the plan's deadline for sending claims, that cost is normally yours and not mine.
[why=net] > Check your plan's "explanation of benefits" for that date. The number beside "you may owe" is the most that this bill should be.
### What I'm asking
a) Send me a corrected bill. By my count I owe **{fair}**. {fair_why}
b) Stop collecting the rest. Don't send it to a collector or report it to a credit bureau while it's in dispute.
c) Answer me in writing by **{by}**.
If we can't settle it, I'll file a complaint with the federal No Surprises Help Desk and the state's insurance department or attorney general.
Sincerely,
+sign me | {signer}
Enclosed: copies of the bill{why=net,ins: and my plan's statement}{why=est: and the estimate}
`;
