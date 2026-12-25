export default String.raw`
slug: contract-lawyer-agreement
title: *Contract lawyer* agreement
name: Contract lawyer agreement
also: freelance attorney agreement, contract attorney agreement, project attorney contract, outsourced legal work agreement, brief writer agreement
use: A firm hires a freelance lawyer for a brief, a hearing or a busy month, with conflicts, credit and pay settled first.
kind: contract
area: business
when: You need more hands, or a skill that you don't have, for one matter or a few weeks.
not: They'll be with you every week for years. Think about the [of-counsel-agreement], or employment.
sign: The firm and the freelance lawyer, before you share any client information.
state: Telling the client | if the freelancer works outside your office, or you charge more than you pay, tell the client. Several states say that you must.
state: Another state's law | a freelancer who appears in court or signs papers must be admitted there. For research and drafts that you review, usually not.
law: You're responsible for the work of lawyers you supervise | Minn. R. Prof. Conduct 5.1 | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/5.1/
law: What you charge still has to be reasonable | Minn. R. Prof. Conduct 1.5 | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/1.5/
law: Employee or contractor, for taxes | IRS, Independent contractor or employee | https://www.irs.gov/businesses/small-businesses-self-employed/independent-contractor-self-employed-or-employee
q: Can I bill the client more than I pay the freelancer? | In most states yes, if the bill is for legal work and the total is reasonable. If you bill it as an expense, you charge only what you paid.
q: Do I have to check their work? | Yes. Your name is on it. Read it, open every case, and allow time for that.
with: of-counsel-agreement, co-counsel-agreement, firm-ai-policy, consulting-agreement
---
@ The two sides
firm: Firm | Ortiz and Vance LLP
free: Freelance lawyer | Leila Haddad
bar: Where they're admitted | New York, and the Second Circuit
date: Date | 2027-05-03 | date
@ The project
matter: Matter | Harborline Foods v. Coldstream Logistics
work: What they'll do | research and write the plaintiff's brief for partial summary judgment, up to 25 pages | long
due: First draft due | 2027-05-24 | date
rounds: Rounds of changes included | 2 | number
@ The money
how? How they're paid | *flat: A flat fee | hour: By the hour
fee: Flat fee | 3400 | money
rate: Hourly rate | 125 | money
cap: Most hours without asking | 30 | number
pay: Days to pay | 15 | number
@ How they'll work
ai? AI tools | *ask: Only tools the firm has approved | none: None
name? Whose name is on it | *firm: Only the firm's | both: Theirs as well
---
# Contract lawyer agreement
**{firm}** (the **"Firm"**) hires **{free}** (the **"Freelancer"**), a lawyer admitted in {bar}, for the project below. It's dated {date}.
## Conflicts first {#conflicts}
a) The Firm has given the Freelancer the names in {matter}. **The Freelancer has checked them, and has no conflict.**
b) The Freelancer won't work for anyone on the other side of this matter while it's open, or use anything learned here for someone else, ever.
c) If a conflict turns up, the Freelancer stops and says so the same day.
> Send the names before you send the file. A conflicted freelancer who has read the file can put your whole firm out of the case.
## The work {#work}
a) The Freelancer will {work}.
b) A first draft is due on {due}. The price includes {rounds} rounds of changes.
c) **The Freelancer does the work personally**, opens and reads every case and record cite, and marks anything that isn't certain.
d) {ai=ask:The Freelancer may use only AI tools that the Firm has approved in writing for this matter, says where they were used, and is responsible for every word.}{ai=none:The Freelancer won't use generative AI for this work, or put any of it into an AI tool.}
e) The Firm supervises the work, and decides what to file. The Freelancer doesn't talk to the client, the other side or the court unless the Firm asks.
## Money {#money}
[how=flat] a) The Firm pays a flat fee of {fee}, half on signing and half with the final draft.
[how=hour] a) The Firm pays {rate} an hour, in tenths, for up to {cap} hours. More needs a yes first.
b) It pays within {pay} days after each invoice, **whether or not its client has paid**.
c) If the project is canceled, the Freelancer is paid for the work done so far.
d) The Firm may charge its client a reasonable amount for this work, and it tells the client what its rules require.
## Whose work it is {#owns}
a) The Firm owns the work once it has paid for it. Until then it may use it only to meet a court deadline.
b) {name=firm:Only the Firm's name goes on what's filed. The Freelancer may say, without naming the client or the case, that they write briefs for law firms.}{name=both:The Freelancer's name goes on what's filed, if they're admitted in that court and agree with what it says.}
## Independent {#independent}
The Freelancer is an independent contractor: they choose their own hours and place, use their own tools, work for others, and pay their own taxes. They keep their license in good standing, and carry malpractice insurance if the Firm's policy doesn't cover them.
+confidential
+disputes New York | the state courts in Kings County, New York
+general
+sign freelancer | {free}
+sign firm | {firm} | by
`;
