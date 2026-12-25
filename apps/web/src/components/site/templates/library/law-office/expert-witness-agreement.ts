export default String.raw`
slug: expert-witness-agreement
title: *Expert witness* agreement
name: Expert witness agreement
also: expert retention letter, expert engagement agreement, consulting expert agreement, testifying expert contract, expert witness fee agreement
use: Hires an expert for a case: their hourly rates, what stays private, and what they'll have to show the other side.
kind: contract
area: litigation
when: You need an engineer, doctor, accountant or other specialist to advise you or to testify.
not: They saw what happened. That's a fact witness, and you can't pay them for what they say.
sign: The law firm and the expert, and the client if the client pays directly.
state: Every state | bans paying an expert by the result. Hourly or flat fees only.
state: Some states | let the other side see drafts and notes that federal courts protect. Ask before anyone writes.
law: What the report must contain | Fed. R. Civ. P. 26(a)(2)(B) | https://www.law.cornell.edu/rules/frcp/rule_26
law: When a judge will let an expert testify | Fed. R. Evid. 702 | https://www.law.cornell.edu/rules/fre/rule_702
law: No paying for a result | Minn. R. Prof. Conduct 3.4 | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/3.4/
q: Who hires the expert, the firm or the client? | The firm, nearly always. It keeps the expert's early work inside the lawyer's own protected work.
q: What will the other side see? | In federal court: the report, the facts and assumptions you gave, and what the expert was paid. Not drafts, and not most emails with you.
q: What if a judge keeps the expert out? | The bill is still owed. Check their past testimony before you sign, above all for a judge who's done it before.
with: initial-disclosures, discovery-plan, protective-order, engagement-letter-hourly
---
@ Who
firm: Law firm | Ortiz and Vance LLP
firm_address: Firm's address and email | 48 Court Street, Suite 900, Brooklyn, NY 11201, amelia@ortizvance.example | long
expert: Expert | Dr. Nils Aaberg, P.E.
expert_address: Expert's address and email | 700 Science Park Road, Troy, NY 12180, nils@aaberg.example | long
client: Client | Harborline Foods, Inc.
date: Date | 2027-05-10 | date
@ The work
case: The case | Harborline Foods, Inc. v. Coldstream Logistics, LLC, No. 1:27-cv-00412 in the Southern District of New York | long
field: What they're an expert in | commercial refrigeration
question: What you're asking them | why freezer 3 failed on July 18, 2026, and whether ordinary upkeep would have prevented it | long
kind? What they'll do | advise: Advise only | *testify: Advise, and testify if asked
@ The money
rate: Hourly rate | 375 | money
court_rate: Hourly rate for testifying | 500 | money
advance: Paid in advance | 5000 | money
most: Most they may bill without asking | 15000 | money
pays? Who owes the bill | *firm: The firm | client: The client
---
# Expert witness agreement
**{firm}** (the **"Firm"**), of {firm_address}, hires **{expert}** (the **"Expert"**), of {expert_address}, from {date}. The Firm represents {client} (the **"Client"**) in {case} (the **"Case"**).
## The work {#work}
a) The Expert will use their knowledge of {field} to look at this: {question}.
b) {kind=advise:The Expert will advise the Firm and won't testify. The Firm will try to keep their name and work private.}{kind=testify:The Expert will advise the Firm and, if the Firm asks, write a report and testify.}
c) **The Expert's opinions are their own.** Nobody will tell them what to conclude, and nothing here depends on what they find.
> Ask for bad news by phone before anything is written. An expert who tells you early that you're wrong has earned the fee.
## Conflicts {#conflicts}
The Expert has checked, and isn't working for anyone on the other side, has no money in the outcome, and has told the Firm about every time they've been kept out or criticized by a judge. They won't take work against the Client in this dispute.
## Fees {#fees}
a) {rate} an hour for work, {court_rate} an hour for testifying, half the hourly rate for travel, and real costs with receipts.
b) {advance} is due now, and comes off the last bill. What isn't used is paid back.
c) Bills come monthly and say what was done each day. {pays=firm:The Firm owes them, whether or not the Client pays the Firm.}{pays=client:The Client owes them, and the Firm doesn't. The Client signs below.} They're due in 30 days.
d) The Expert won't go over {most} without asking first.
**No fee depends on the Expert's opinion or on how the Case ends.**
> Every fee will come up on the stand. A clear hourly rate is easy to defend.
## Keeping things private {#private}
a) What the Expert learns in this work is confidential, and is part of the Firm's work for the Client. The Expert shows it to nobody without the Firm's written yes or a court order.
b) They'll sign and follow any protective order in the Case.
c) They won't put anything from the Case into an AI tool unless the Firm has approved it in writing.
d) If they get a subpoena or a call about the Case, they'll tell the Firm the same day, and answer nothing first.
## Papers and drafts {#papers}
a) The Expert keeps everything they rely on, and a list of it. They write no draft or summary until the Firm asks for one.
[kind=testify] b) A report for a federal court lists every opinion and the reasons for it, the facts and exhibits, the Expert's qualifications and ten years of publications, four years of testimony, and what they're paid. The Expert will keep those lists current.
[kind=testify] c) Emails with the Firm may have to be shown where they're about pay, or give the facts or assumptions the Expert used. Write each one as if a judge will read it.
## Time {#time}
The Expert will meet the dates the Firm gives in writing, and keep free the days it asks for. If they fall ill or can't go on, they'll say so at once and help someone else to take over.
## Ending it {#ending}
Either side may end this in writing, but the Expert won't leave within 60 days of a report, a deposition or a trial without a serious reason. The Expert is paid for work done, and returns or destroys the Case papers when the Firm says so.
+general
+law New York | the state and federal courts in Kings County, New York
+sign firm | {firm} | by
+sign expert | {expert}
[pays=client] +sign client | {client} | by
`;
