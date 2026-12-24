export default String.raw`
slug: claim-notice-letter
title: Tell your insurer about a *loss*
name: Notice of insurance claim
also: insurance claim letter, property damage claim letter, homeowners claim letter, notice of loss, water damage claim letter, fire damage claim, first notice of loss
use: Reports a loss to your insurance company in writing, lists the damage, and asks for what you'll need from them.
kind: letter
area: personal-injury
when: A fire, a storm, a leak, a theft or an accident has cost you something that you're insured for.
not: A health plan refused to pay for care. Use the [insurance-appeal].
sign: Whoever is named on the policy. Call first if it's urgent, then send this the same day.
state: Florida | you have one year to report a new claim on your home. The insurer has 7 days to answer you, and 60 days to pay or deny it.
state: Texas | the insurer has 15 days to confirm your claim, start looking into it and tell you what it needs.
state: Your policy | may set its own steps, such as a signed "proof of loss" within 60 days of being asked. Read that page first.
law: Florida: the insurer's deadlines | Fla. Stat. § 627.70131 | https://m.flsenate.gov/Statutes/627.70131
law: Florida: yours | Fla. Stat. § 627.70132 | https://m.flsenate.gov/Statutes/627.70132
law: Texas: 15 days | Tex. Ins. Code § 542.055 | https://statutes.capitol.texas.gov/Docs/IN/htm/IN.542.htm#542.055
q: Should I clean up before they come? | Stop it from getting worse, take photos of everything first, and keep what's broken until they've seen it. Save every receipt.
q: They want a recorded statement. Do I have to give one? | To your own insurer, usually yes, but you can choose a time and have a lawyer there. You don't have to give one to the other side's.
q: The offer is too low. What can I do? | Ask for the adjuster's report, get your own estimate, and answer in writing. Many policies let each side pick an appraiser. For a big loss, call a lawyer before you sign.
with: insurance-appeal, demand-for-payment, home-improvement-contract, contractor-demand
---
@ You and the policy
me: Your name and address | Elena Kovacs\n2604 Bayshore Road\nSarasota, FL 34234 | lines
phone: Phone and email | (555) 010-0182, elena.kovacs@mail.example
signer: Who signs | Elena Kovacs
date: Date | 2027-08-30 | date
to: The insurer, and its address for claims | Gulf Harbor Insurance Company\nClaims Department\n1 Harbor Plaza\nTampa, FL 33602 | lines
policy: Policy number | GH-HO3-118 4402
@ What happened
what: What happened, in one or two sentences | A pipe under the kitchen sink burst while we were at work, and water ran for about five hours. | long
on: Date of the loss | 2027-08-26 | date
where: Where | 2604 Bayshore Road, Sarasota
report: Police, fire or repair report, if there is one | Plumber's report by Ortega Plumbing, August 26, 2027
@ The damage
list: What's damaged | Kitchen: lower cabinets, floor and one wall\nHall: about 200 square feet of oak floor\nA rug, a bookcase and about 40 books | lines
guess: Your first estimate, if you have one | 28000 | money
stop: What you've done to keep it from getting worse | The water is off, a company has been drying the rooms since August 26, and everything damaged is in the garage. | long
live? Can you live there? | *yes: Yes | no: No
stay: Where you're staying | the Seaway Inn, at $165 a night, since August 26 | long
@ When they can come
visit: Times that work for you | any weekday after 9 a.m., with a day's notice | long
---
{me}
{phone}
{date}
**By certified mail and email**
{to}
**Notice of claim: policy {policy}**
To whom it may concern:
I'm reporting a loss under this policy, and making a claim.
### What happened
On **{on}**, at {where}: {what}
Report: {report}.
> Say what happened, not whose fault it was or why. "Water ran for five hours" is a fact. "I forgot the tap" is a debate.
### What's damaged
- {list}
My first estimate is about **{guess}**. It's only an estimate, and it may go up as walls and floors are opened.
### What I've done
{stop} I have photos and receipts for all of it.
[live=no] We can't live there for now. We're staying at {stay}. Please confirm that the policy pays for that, and how much and for how long.
### What I need from you
a) A claim number, and the name, phone and email of the person handling it.
b) A complete, certified copy of my policy, with every change to it.
c) Every form you want from me, and the date each one is due.
d) An inspection soon. {^visit} would work.
e) An advance on anything that you agree is covered.
Please tell me in writing if you think that any part of this isn't covered, and which words of the policy you're relying on.
> Keep a claim diary: who called, when, and what they said. Follow each call with a two-line email.
Sincerely,
+sign me | {signer}
Enclosed: photos, receipts and the report
`;
