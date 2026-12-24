export default String.raw`
slug: itemized-bill-request
title: Ask for an *itemized* bill
name: Itemized medical bill request
also: request itemized hospital bill, medical bill letter, hospital financial assistance request, charity care letter, bill with CPT codes request
use: Asks a hospital or clinic for a line-by-line bill, and for its financial help form, before you pay anything.
kind: letter
area: bankruptcy
when: You've had a medical bill with one big number on it, and no idea what it's for.
not: You already have the details, and something is wrong. Use the [medical-bill-dispute].
sign: The patient, or whoever got the bill.
state: Nonprofit hospitals | have to offer financial help, and can't sue you or report you until they've given you time to ask. You can apply for up to 240 days after the first bill.
state: California | hospitals have to offer help to uninsured patients, and to those with high costs, who earn up to 400 percent of the federal poverty level.
state: Medicare | gives you a right to an itemized statement within 30 days.
law: Hospitals must have a financial help policy | 26 C.F.R. § 1.501(r)-4 | https://www.law.cornell.edu/cfr/text/26/1.501(r)-4
law: What they must do before they collect | 26 C.F.R. § 1.501(r)-6 | https://www.law.cornell.edu/cfr/text/26/1.501(r)-6
law: Medicare patients: a statement within 30 days | 42 U.S.C. § 1395b-7 | https://www.law.cornell.edu/uscode/text/42/1395b-7
law: California's rule for hospitals | Cal. Health & Safety Code § 127405 | https://california.public.law/codes/health_and_safety_code_section_127405
law: Your rights with medical bills | CMS, Medical bill rights | https://www.cms.gov/medical-bill-rights
q: What should I look for when it comes? | The same thing charged twice, a drug that you never had, a room for the day you went home, and "level 5" emergency care for something small.
q: Will asking hurt my credit? | No. Asking is free, and many hospitals put the account on hold while they answer.
q: I can't pay even if it's right. What then? | Ask for the financial help form anyway. People with ordinary jobs often qualify for part of it.
with: medical-bill-dispute, insurance-appeal, payment-plan, medical-records-request
---
@ You
me: Your name and address | Terrence Boyd\n5520 Euclid Avenue, Apartment 9\nCleveland, OH 44103 | lines
signer: Who signs | Terrence Boyd
date: Date | 2027-03-29 | date
@ The bill
to: Hospital or clinic, and its billing address | Lakeview General Hospital\nPatient Accounts\n2000 Lakeside Avenue\nCleveland, OH 44114 | lines
account: Account number | 7730-2218
patient: Patient's name | Terrence Boyd
seen: Date of the visit | 2027-02-16 | date
amount: Amount on the bill | 4870 | money
@ Insurance
cover? Do you have insurance? | *yes: Yes | medicare: Medicare | no: No
plan: The plan, and your member number | Buckeye Mutual, member number BM 220 518 | text
billed? Did they bill it? | *unsure: I'm not sure | yes: Yes | no: No
@ What you want
help? Do you want to ask for financial help? | *yes: Yes | no: No
mail: How to send it | by mail to the address above, or to terrence.boyd@mail.example | long
---
{me}
{date}
**By certified mail and email**
{to}
**Account {account}: please send an itemized bill**
To whom it may concern:
I've had a bill for **{amount}** for {patient}'s visit on {seen}. It doesn't show what the money is for. Before I pay, please send me:
a) an itemized bill, with the date, the billing code, the number of units and the price for each item;
b) a list of anything that has been paid or taken off so far, and by whom;
c) the name of every doctor or group that will bill me separately for the same visit.
> Codes let you check a price. Type a code and your city into any fair-price site and you'll see what others pay.
### Insurance
[cover=yes] I'm covered by {plan}. {billed=unsure:Please tell me whether you've billed them, on what date, and what they said.}{billed=yes:Please send me the date you billed them, and what they answered.}{billed=no:Please bill them now, and don't bill me until they've answered.}
[cover=medicare] I have Medicare. Federal law gives me an itemized statement within 30 days of asking (42 U.S.C. § 1395b-7).
[cover=no] I don't have insurance. Please tell me your price for people who pay for themselves. If you gave me a good faith estimate before the visit, send me a copy.
[help=yes] ### Financial help
[help=yes] Please send me your financial assistance policy, the plain summary of it and the form, and count this letter as the day I first asked.
[help=yes] > Tax-exempt hospitals have to take a form for at least 240 days after the first bill. If you qualify, they have to pay back anything extra that you've paid.
### Until then
Please put the account on hold. Don't add late fees, send it to a collector, or report it to a credit bureau while you answer this. I'm not refusing to pay what I really owe.
Please answer within 30 days, {mail}.
Sincerely,
+sign me | {signer}
`;
