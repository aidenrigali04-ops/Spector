export default String.raw`
slug: software-license
title: Software *license* agreement
name: Software license agreement
also: end user license agreement, EULA, perpetual license, on-premises license, enterprise software license
use: Lets a customer install and run your software on its own computers without buying the software itself.
kind: contract
area: intellectual-property
when: The customer will install a copy and run it on its own machines.
not: It runs on your servers and customers sign in. Use the [saas-agreement].
not: You're giving up the software for good. Use the [technology-assignment].
sign: Someone with authority signs for each company, before you send the installer or the key.
state: Maryland, Virginia | have a special law for software contracts, called UCITA, that fills gaps in ways that often favor the seller. This agreement says it doesn't apply.
law: The owner of a copy may make one backup | 17 U.S.C. § 117 | https://www.law.cornell.edu/uscode/text/17/117
law: What a copyright owner controls | 17 U.S.C. § 106 | https://www.law.cornell.edu/uscode/text/17/106
q: Is a license the same as a sale? | No. The customer gets permission to run copies, on the terms written here. You still own the software, and can license it to anyone else.
q: What happens if we go out of business? | Bigger customers ask for the source code to be held by a third party who hands it over if you close. This agreement has that as a choice.
with: service-level-agreement, mutual-nda, software-development-agreement
---
@ Who
owner: Software company | Quarry Peak Software, LLC
owner_address: Software company's address | 1200 Range Avenue, Bozeman, MT 59715 | long
customer: Customer | Delmar Foundry and Machine Co.
customer_address: Customer's address | 88 Furnace Road, Pueblo, CO 81004 | long
date: Start date | 2027-04-01 | date
@ The software
software: Name and version | Quarry Peak Shop Planner, version 9
does: What it does | plans jobs, machines and shifts on a factory floor | long
copies: How many machines it can run on | 12 | number
where: Where it can be used | the Customer's plants in Pueblo and Trinidad, Colorado | long
@ The price
length? How long the license lasts | *good: For good | year: A year at a time
fee: License fee | 48000 | money
care: Yearly fee for updates and support | 7200 | money
@ Safety net
escrow? Source code held by a third party | *no: No | yes: Yes, released if the company closes
cap: The most either side can owe | the license fee | long
---
# Software license agreement
This agreement starts on {date}. It is between **{owner}** of {owner_address} (the **"Owner"**) and **{customer}** of {customer_address} (the **"Customer"**).
## The license {#license}
a) The Owner gives the Customer a license to install and run {software}, which {does} (the **"Software"**), on up to {copies} machines at {where}.
b) The license is {length=good:permanent, once the license fee is paid}{length=year:for one year at a time, and continues each year the license fee is paid}. It isn't exclusive, and the Customer can't pass it on, except together with its whole business.
c) The Customer may keep one backup copy, and may move the Software from one machine to another as long as the number stays within the limit.
> A license is permission, so spell out its edges: how many copies, where, for whom and for how long.
## What the Customer won't do {#limits}
The Customer won't:
- let anyone outside its business use the Software, or rent, lend or sell it
- take the Software apart to see how it works, except where the law allows that in spite of this agreement
- remove a copyright notice, or get around a license key
- send the Software to a country or person that U.S. export law doesn't allow
## Price {#price}
a) The license fee is {fee}{length=year: a year}, due within 30 days of the invoice.
b) Updates and support are {care} a year, starting on the day the Software is delivered. {length=good:The Customer can stop them at the end of any year and keep using the version it has.}{length=year:They come with every year of the license.}
c) Prices don't include sales tax.
## Delivery and a trial run {#delivery}
a) The Owner will deliver the Software and its written guide within five business days after the start date.
b) The Customer has 30 days to try it. If it doesn't do what the guide says and the Owner can't fix that within 30 days of being told, the Customer may return it and get all its money back.
## Updates and support {#support}
While the yearly fee is paid, the Owner will:
- send every update and new version
- answer questions by phone and email on business days, within one business day
- fix errors that keep the Software from doing what its guide says
- say at least a year ahead if it plans to stop supporting a version the Customer uses
## Who owns the Software {#ownership}
The Owner keeps every right in the Software, in all its versions. The Customer owns the data it creates with the Software, and nothing here gives the Owner any right to that data.
## Checking the count {#audit}
Once a year at most, with 30 days' written notice, the Owner may ask for a signed list of the machines the Software runs on. If the list shows more than the license covers, the Customer pays for the extra ones at the same price per machine.
> A signed list gets the same answer as an inspection without strangers walking around the plant.
## Promises {#promises}
a) The Owner promises that it has the right to give this license, that the Software will do what its guide says for a year after delivery, and that it holds no hidden code that could shut it down or let someone in.
b) **Beyond that, the Software comes as it is, with no other promises, including that it suits a particular purpose.**
c) If someone claims the Software infringes their patent, copyright or trade secret, the Owner will defend the Customer and pay what a court awards or a settlement costs. It may replace the Software, or take it back and refund the license fee, less a fifth for each year of use.
[escrow=yes] ## Source code held in reserve {#escrow}
[escrow=yes] a) Within 30 days after the start date, the Owner will place the Software's source code, and what's needed to build it, with a software escrow company the parties both accept. It will replace that copy with each new version. The Customer pays the escrow company.
[escrow=yes] b) The escrow company will release it to the Customer if the Owner closes, goes into bankruptcy and stops support, or stops support without a replacement for 60 days while the Customer is paying for it.
[escrow=yes] c) The Customer may then use the source code only to keep its own copies running, and must keep it secret.
[escrow=yes] > Test it once. A deposit nobody has ever tried to build is often missing something.
+confidential
+liability
## Ending it {#ending}
a) The Owner may end the license if the Customer breaks {#limits} or doesn't pay, and doesn't put that right within 30 days of being told in writing.
b) The Customer may end it at any time. Fees already paid aren't returned, except where this agreement says so.
c) When the license ends, the Customer deletes every copy and confirms it in writing. It keeps its data.
+disputes Montana | the state courts in Gallatin County, Montana
## Two laws that don't apply {#excluded}
The parties agree that the Uniform Computer Information Transactions Act and the United Nations Convention on Contracts for the International Sale of Goods don't apply to this agreement.
+general
+sign owner | {owner} | by
+sign customer | {customer} | by
`;
