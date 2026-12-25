export default String.raw`
slug: letter-of-representation
title: Letter of *representation*
name: Letter of representation
also: notice of representation, representation letter to insurance company, attorney representation letter, LOR letter, notice of attorney representation
use: Tells an insurer or the other side that you're the client's lawyer now, and to talk only to you.
kind: letter
area: personal-injury
when: You've just been hired, and someone is calling your client.
not: A case has been filed. Use the [notice-of-appearance].
sign: The lawyer. Send it the day the client signs, by email and by mail that's tracked.
state: Florida | makes an insurer hand over its policy details within 30 days of a written request.
state: Other states | have their own rules on policy limits. Some say nothing until a lawsuit is filed.
law: Another lawyer can't talk to your client | Minn. R. Prof. Conduct 4.2 | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/4.2/
law: Florida's 30 days for policy details | Fla. Stat. § 627.4137 | https://m.flsenate.gov/Statutes/627.4137
q: Do I have to prove I'm the lawyer? | Not usually, but some insurers ask for the client's signed authorization. Attach it and save a week.
q: What shouldn't I say? | Anything about fault, how badly your client is hurt, or a number. This letter is only about who to call.
with: contingency-fee-agreement, litigation-hold, injury-demand-letter, hipaa-authorization
---
@ From
lawyer: Lawyer | Lena Fuentes
firm: Firm, address, phone and email | Fuentes Law, PLLC\n915 East 6th Street, Austin, TX 78702\n(555) 010-0144\nlena@fuenteslaw.example | lines
date: Date | 2027-01-18 | date
@ To
to: Who it's going to | Claims Department, Lone Star Mutual Insurance Company
to_address: Their address | PO Box 44120\nDallas, TX 75244 | lines
@ The matter
client: Client | Marisol Vega
other: The other side, or the insured person | Brightline Retail, Inc.
number: Claim or file number, if there is one | 26-118834
what: What it's about | her fall at the Brightline store on South Congress Avenue on October 3, 2026 | long
keep: Evidence to keep | store video from noon to 3 p.m. that day, the incident report, cleaning logs, and the mat and the floor as they are | long
---
{firm}
{date}
{to}
{to_address}
**We represent {client}{number?:. Claim number {number}}**
To whom it may concern:
This firm represents {client} in {what}. Your side is {other}.
**From today, please send every letter, call and message to me and not to {client}.** That goes for adjusters, investigators and doctors you hire. Please don't ask {client} for a recorded statement. If you have one already, send me a copy.
> Adjusters call early because people say too much when they're hurt. This sentence stops it.
### Please send within 30 days
- the name of every insurer that may cover this, with policy numbers and limits
- a copy of each policy, with its declarations page
- any statement, photo or report you have from {client}
- the name and number of the person handling the claim
### Please keep
Keep everything about this, including {keep}. Stop anything that would delete or repair it. If you lose it after getting this letter, we'll tell the court.
> Store video is often recorded over within weeks. If it's the heart of the case, send this by courier and call as well.
Any permission {client} gave you before today to get records is withdrawn. We'll send medical records and bills when treatment allows. This letter doesn't make a demand, or give up any right.
Thank you. I look forward to hearing from you.
Sincerely,
+sign lawyer | {lawyer}
`;
