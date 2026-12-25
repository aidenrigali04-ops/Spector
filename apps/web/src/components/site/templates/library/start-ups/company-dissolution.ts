export default String.raw`
slug: company-dissolution
title: Plan to *close* a company
name: Plan of dissolution
also: articles of dissolution, dissolve corporation, corporate dissolution resolution, winding up, shut down a startup
use: The board and owners agree to shut the company down, in the order the law expects: debts first, owners last.
kind: record
area: business
when: You've decided to close a corporation and want to do it properly.
when: You want to stop paying yearly taxes and filing reports for a company you no longer use.
not: The company can't pay its debts. Talk to a bankruptcy lawyer before anyone is paid, because paying the wrong person first can become your own problem.
sign: Every director signs the first part, and holders of enough shares sign the second. Then file with the state.
state: Delaware | wants its franchise tax paid up to the end before it accepts a certificate of dissolution.
state: Every state where the company is registered | needs its own withdrawal, or the yearly bills keep coming.
law: How a Delaware corporation dissolves | 8 Del. C. § 275 | https://delcode.delaware.gov/title8/c001/sc10/index.html
law: The tax form due within 30 days of the decision | 26 C.F.R. § 1.6043-1 | https://www.law.cornell.edu/cfr/text/26/1.6043-1
q: Can't I just stop using the company? | It will go on owing yearly taxes and reports until the state dissolves it, and penalties build up. Closing it properly also starts the clock that limits old claims.
q: Who gets paid first? | Employees and taxes come near the front, then other creditors, then preferred stockholders, then everyone else. Directors who pay owners too early can be made to pay it back.
with: board-consent, stockholder-consent, bill-of-sale
---
@ The company
company: Company's full name | Lanternfish Games, Inc.
state: State it's incorporated in | Delaware
date: Date the board decides | 2027-10-04 | date
why: Why it's closing | The company has stopped selling its product and has no plans for another. | long
@ Doing it
closer: Who will handle it | Priscilla Adeyemi
stop: Last day of business | 2027-10-31 | date
d1: First director | Priscilla Adeyemi
d2: Second director | Jonah Weiss
s1: Largest stockholder | Priscilla Adeyemi
s1_shares: Their number of shares | 6000000 | number
total: Shares in all | 9000000 | number
---
# Plan of dissolution of // {company}
## The board's decision {#board}
On {date} the directors of {company}, a {state} corporation (the **"Company"**), considered its position. {why} They find that closing it is in the best interests of the Company, its creditors and its stockholders. They therefore:
a) approve this plan and the dissolution of the Company;
b) recommend that the stockholders approve them too, and ask for that approval; and
c) put {closer} in charge of carrying the plan out, with the authority to sign whatever it needs.
## What will be done {#steps}
a) **Stop.** The Company will stop doing business on {stop}, except what's needed to close it.
b) **Tell people.** It will tell employees, customers, suppliers, landlords, lenders and insurers in writing, and give known creditors a date to send in their claims.
c) **Collect.** It will collect what it's owed and sell what it owns at a fair price. A sale to a director, officer or stockholder needs the approval of a director who has no interest in it.
d) **Pay.** It will pay wages, taxes and its other debts, and set aside enough for claims it knows about or can reasonably expect.
e) **Share out what's left.** Only then will it pay the stockholders, in the order the certificate of incorporation sets.
f) **File.** It will file IRS Form 966 within 30 days after the stockholders approve this plan, final tax returns with the "final return" box checked, final payroll reports, and a certificate of dissolution in {state}. It will withdraw everywhere else it's registered.
g) **Keep records.** {closer} will keep the Company's books and records for seven years.
> Do (d) before (e), whatever anyone says. It's the one mistake here that can follow you home.
> Keep the insurance going, or buy "tail" coverage for directors, until old claims can no longer be made.
## Intellectual property and data {#assets}
Before the last day of business, the Company will decide in writing who receives its names, domains, code and accounts. It will delete or lawfully transfer personal information it holds about customers and employees, as its privacy policy promises.
## If plans change {#change}
The board may stop this plan before the certificate of dissolution is filed, if the stockholders agree.
### Directors
+sign first_director | {d1}, director
+sign second_director | {d2}, director
## The stockholders' approval {#stockholders}
The undersigned hold {s1_shares} of the {total} shares entitled to vote, which is enough to approve this at a meeting. They approve the plan and the dissolution of the Company by written consent.
+sign stockholder | {s1}
`;
