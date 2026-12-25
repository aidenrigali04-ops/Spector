export default String.raw`
slug: of-counsel-agreement
title: *Of counsel* agreement
name: Of counsel agreement
also: of counsel contract, senior counsel agreement, of counsel relationship letter, attorney of counsel terms
use: A lawyer works closely with a firm without being a partner or an employee, and both know what that means.
kind: contract
area: business
when: A retiring partner is staying on, or a specialist will be available to your clients and use your name.
not: You need someone for one project. Use the [contract-lawyer-agreement].
sign: The lawyer and the firm.
state: The words "of counsel" | mean a close, regular, personal relationship. Using them for a lawyer you call twice a year is misleading.
state: Conflicts | run both ways: one lawyer's conflict usually becomes the whole firm's.
law: How conflicts spread through a firm | Minn. R. Prof. Conduct 1.10 | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/1.10/
law: You can't stop a lawyer from practicing afterward | Minn. R. Prof. Conduct 5.6 | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/5.6/
law: Employee or contractor, for taxes | IRS, Independent contractor or employee | https://www.irs.gov/businesses/small-businesses-self-employed/independent-contractor-self-employed-or-employee
q: Can someone be of counsel to two firms? | Yes, in most states, as long as each relationship is real. But then the conflicts of both firms run through one person, and that gets hard quickly.
q: Do we need to change our insurance? | Tell your insurer. Many cover an of counsel lawyer only for work done for the firm, and only if they've been named.
with: contract-lawyer-agreement, co-counsel-agreement, succession-plan
---
@ The two sides
firm: Firm | Holloway Ferris, PLLC
who: Lawyer | Bernard Achterberg
date: Starts on | 2027-07-01 | date
@ The role
title: Title on the door | Of Counsel
does: What they'll do | advise on land use matters, mentor younger lawyers, and stay available to longtime clients | long
hours: Time | about ten hours a week
own? Do they also have clients of their own? | *yes: Yes, outside the firm | no: No, all work goes through the firm
@ The money
base: Paid each month | 2500 | money
share: Percent of what the firm collects for their work | 45 | number
bring: Percent of what the firm collects from clients they bring | 15 | number
gives: What the firm provides | an office two days a week, an assistant's help, and research tools | long
@ Ending it
notice: Days' notice to end it | 60 | number
---
# Of counsel agreement
**{firm}** (the **"Firm"**) and **{who}** (the **"Lawyer"**) agree that from {date} the Lawyer will be **{title}** to the Firm.
## The relationship {#role}
a) The Lawyer will {does}, for {hours}.
b) It's a close and regular relationship. The Lawyer isn't a partner, a shareholder or an employee, has no vote and no share in profits or losses, and can't bind the Firm.
c) The Lawyer keeps a license in good standing, and tells the Firm at once about any complaint, claim or arrest.
> Say what the Lawyer isn't, on the website as well. A client who thinks that they've hired a partner may be able to treat them as one.
## Conflicts {#conflicts}
a) **Before taking on any matter, each side checks the other's list of clients.** Neither takes one that would create a conflict without written consent from everyone involved.
[own=yes] b) The Lawyer also has clients outside the Firm. The Lawyer keeps those files apart, uses separate letterhead and a separate trust account, and makes clear to those clients that the Firm isn't their lawyer.
[own=no] b) All the Lawyer's legal work goes through the Firm, under the Firm's engagement agreements and its trust account.
## Money {#money}
a) The Firm pays the Lawyer {base} a month, plus:
- {share} percent of what it collects for the Lawyer's own work
- {bring} percent of what it collects, for three years, from new clients that the Lawyer brings, as far as the rules on fees allow
b) The Firm pays within 15 days after each month ends, with a statement. It decides on rates and bills.
c) The Firm provides {gives}, and pays costs that it approved.
d) The Lawyer is an independent contractor and pays their own taxes, unless the law sees it differently.
## Insurance {#insurance}
The Firm adds the Lawyer to its malpractice policy for work done for the Firm. {own=yes:The Lawyer carries separate insurance for everything else, and shows proof each year.}
## Name and clients {#name}
a) The Firm can use the Lawyer's name and picture with the title {title}, and the Lawyer can use the Firm's name the same way. Both stop within 10 days after this ends.
b) Clients choose their own lawyer. Files of the Firm's clients belong with the Firm unless the client says otherwise.
## Ending it {#end}
a) Either side can end this with {notice} days' written notice, or at once if the other loses a license or seriously breaks this agreement.
b) The Lawyer finishes or hands over open work, and is paid for what's collected on it afterward.
c) Nothing here limits where the Lawyer can practice afterward.
+confidential
+disputes Vermont | the state courts in Washington County, Vermont
+general
+sign lawyer | {who}
+sign firm | {firm} | by
`;
