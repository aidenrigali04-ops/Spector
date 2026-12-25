export default String.raw`
slug: technology-assignment
title: *Technology* assignment agreement
also: IP assignment, intellectual property assignment, founder IP assignment, invention assignment
use: A founder hands the company what they built before it existed: the code, the designs, the name.
kind: contract
area: intellectual-property
when: You worked on the product before the company was formed and are about to receive founder shares.
when: An investor's lawyer has asked how the company came to own its technology.
not: You need every employee to assign future work. Use the [employee-confidentiality-agreement].
sign: The founder signs and an officer signs for the company. If a patent or patent application is being assigned, sign the short form in Attachment B before a notary, so it can be recorded.
law: Copyright moves only in a signed writing | 17 U.S.C. § 204(a) | https://www.law.cornell.edu/uscode/text/17/204
law: Patents and applications are assigned in writing, and recorded | 35 U.S.C. § 261 | https://www.law.cornell.edu/uscode/text/35/261
law: A trademark goes with the goodwill of its business | 15 U.S.C. § 1060 | https://www.law.cornell.edu/uscode/text/15/1060
q: Why isn't the founders' agreement enough? | It may only promise to assign the work later. This one does it today, in words that take effect when you sign, which is what a court and a buyer look for.
q: I built part of it at my old job. What now? | Stop and read what you signed there. If you used that employer's time, equipment or secrets, it may own part of what you made. Say so in Attachment A and get a lawyer before you raise money.
with: founder-stock-purchase, founders-agreement, employee-confidentiality-agreement
---
@ Who
founder: Founder | Marcus Bell
founder_address: Founder's address | 14 Dock Street, Annapolis, MD 21401 | long
company: Company's full name | Tidewater Robotics, Inc.
company_kind: What it is | a Delaware corporation
date: Date | 2027-02-15 | date
@ What's being assigned
business: The company's business | small underwater robots that inspect piers and ship hulls | long
items: What you made | Hull-tracking software, all versions\nMechanical drawings for the TR-1 frame and thruster mounts\nThe name Tidewater Robotics and the domain tidewaterrobotics.example\nLab notebooks and test data from 2026 | lines
exchange? What the founder gets for it | *shares: Founder shares, under a separate purchase agreement | cash: Money
amount: Amount paid | 1000 | money
---
# Technology assignment agreement
This agreement is made on {date} between **{founder}** of {founder_address} (the **"Founder"**) and **{company}**, {company_kind} (the **"Company"**).
## What's assigned {#assigned}
a) The Founder assigns to the Company, now and for good, everything the Founder has made, alone or with others, that relates to {business} (the **"Technology"**), and all rights in it anywhere in the world.
b) The Technology includes these things, and everything else that fits (a), whether or not it's on this list:
- {items}
c) The rights assigned include patents and the right to apply for them, copyrights, trademarks with the goodwill they stand for, trade secrets, domain names and accounts, and the right to sue for past infringement of any of them.
> "Assigns", not "agrees to assign". The first moves ownership today; the second is only a promise.
## What the Founder gets {#exchange}
{exchange=shares:In exchange, the Company is issuing the Founder shares of its common stock under a separate stock purchase agreement of the same date. The parties agree that's fair payment.}{exchange=cash:In exchange, the Company is paying the Founder {amount} on signing. The parties agree that's fair payment.}
## What the Founder keeps {#keeps}
a) Attachment A lists anything related to the Company's business that the Founder made and is **not** assigning. If it's empty, there's nothing.
b) If something on that list is used in a Company product, the Company may use it, change it and let its customers use it, forever, everywhere and free of charge.
## Moral rights {#moral}
To the extent the law allows, the Founder gives up, and agrees not to enforce against the Company or its customers, any right to be named as author or to object to changes in the Technology.
## What the Founder promises {#promises}
The Founder promises that, as far as they know after thinking about it carefully:
a) they have the right to assign the Technology, and haven't promised any of it to anyone else;
b) no employer, university, client or government grant has a claim to it, except as Attachment A says;
c) it doesn't copy anyone's work or use anyone's secrets, and Attachment A lists any open-source software in it with its license; and
d) everyone who helped make it is named in Attachment A.
> The four places trouble hides: an old employer, a university lab, a friend who helped, and open-source code.
## Help later on {#help}
The Founder will sign what the Company reasonably needs to register, transfer or defend these rights, during and after their time there. The Company pays the cost. If the Company can't get the Founder's signature after reasonable effort, the Founder appoints the Company to sign for them, for that purpose only. That appointment can't be withdrawn.
+law
+general
+sign founder | {founder}
+sign company | {company} | by
=== What isn't assigned, and what the Company should know {#exceptions}
|| Subject | Details
| Things the Founder is keeping |
| Employers, schools, clients or grants that could have a claim |
| Open-source software in the Technology, with licenses |
| Other people who helped make it |
=== Short form to record a patent assignment {#recording}
For value received, {founder} assigns to {company}, {company_kind}, the entire right, title and interest in the inventions described in the patent applications and patents listed here, in every application and patent that claims priority from them, and in the right to sue for past infringement.
|| Application or patent number | Title | Filing date
| | |
| | |
> Use this page only if there's a patent or an application. Recording it with the Patent and Trademark Office protects the company against a later buyer.
+sign founder | {founder}
+notary {founder}
`;
