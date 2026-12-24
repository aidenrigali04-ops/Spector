export default String.raw`
slug: executor-letter
title: Letter to a *bank or company* after a death
name: Executor's letter to a bank or company
also: executor notification letter, letter to bank after death, estate account letter, notify credit card company of death, death notification letter
use: Tells a bank, a card company or a utility that someone has died, and asks for what an executor needs from them.
kind: letter
area: estate-planning
when: You're the executor, the administrator, or the person winding things up.
not: The estate is small enough to skip court. Bring the [small-estate-affidavit] instead.
sign: The executor. Send it with a certified copy of the death certificate and your court papers, and keep a list.
state: Your title | is "executor", "administrator" or "personal representative", depending on the state. Use the one on your court papers.
state: Debts | are paid by the estate, not by you. A husband or wife can owe some in community property states.
law: Pay the government before other creditors, or it can come after you | 31 U.S.C. § 3713 | https://www.law.cornell.edu/uscode/text/31/3713
law: The last tax returns | IRS, File the final income tax returns of a deceased person | https://www.irs.gov/individuals/file-the-final-income-tax-returns-of-a-deceased-person
law: Everything an executor does for taxes | IRS, Publication 559 | https://www.irs.gov/publications/p559
law: Government offices to tell | USA.gov, Report a death | https://www.usa.gov/report-a-death
q: How many death certificates do I need? | Ten to twelve certified copies is a safe number. Banks, insurers and the motor vehicle office each keep one.
q: Should I pay the bills that arrive? | Not from your own pocket, and not yet. Open an account for the estate, find out what's owed and what there is, and pay in the order your state sets.
with: last-will, beneficiary-receipt, small-estate-affidavit
---
@ You
exec: Your name | Ellen Marsh
title: Your title on the court papers | Executor
address: Your address, phone and email | 640 Watts Street, Durham, NC 27701\n(555) 010-0181\nellen.marsh@mail.example | lines
date: Date | 2028-10-02 | date
@ The person who died
dead: Full name | Margaret Ann Doyle
died: Date of death | 2028-09-11 | date
court: Court and case number | Buncombe County Superior Court, estate file 28 E 1147
@ Who you're writing to
to: Company and department | Blue Ridge Savings Bank, Estate Services
to_address: Company's address | 100 Patton Avenue\nAsheville, NC 28801 | lines
kind? What they are | *bank: A bank or broker | card: A credit card or lender | util: A utility, phone or subscription
number: Last digits of the account | 4471
ein: Tax number of the estate, last four digits | 7714
---
{exec}
{address}
{date}
**Sent by certified mail**
{to}
{to_address}
**{dead}, who died on {died}: account ending {number}**
To whom it may concern:
I'm writing to tell you that {dead} died on {died}. I'm the {title} of the estate, appointed by {court}. A certified copy of the death certificate and of my court papers are enclosed.
> Never send your only court papers. Ask the clerk for several certified copies, and check that none is older than your bank accepts, often 60 days.
[kind=bank] **Please protect the account.** Stop all cards, checks and automatic payments, and note the date of death on every account and safe deposit box in this name, alone or with someone else.
[kind=bank] **Please send me**, within 15 days:
[kind=bank] - a list of every account, loan and box, with how each is titled and any named beneficiary
[kind=bank] - the balance of each on the date of death, with interest up to that day
[kind=bank] - statements for the last 12 months
[kind=bank] - the forms you need to close the accounts and pay the balance to the estate, whose tax number ends in {ein}
[kind=card] **Please close the account** to new charges, and stop interest, late fees and automatic payments as of the date of death.
[kind=card] **Please send me**, within 15 days:
[kind=card] - the balance on the date of death, and a copy of the signed agreement
[kind=card] - the last 12 statements
[kind=card] - whether anyone else signed for the debt, and whether there's life insurance on it
[kind=card] **This letter isn't a promise to pay.** I'm not personally responsible for this debt. Please send any claim against the estate to me at the address above, in the way state law requires, and don't call other members of the family about it.
> {kind=card:Collectors sometimes ask grieving children to pay "out of respect". Unless you signed for the debt, you don't owe it.}{kind!=card:The value on the day of death matters for taxes and for the court's inventory. Ask everyone for that exact date.}
[kind=util] **Please close the account** as of {date}, or tell me what you need to put it in the estate's name while the home is being settled.
[kind=util] **Please send me** a final bill, and refund any deposit or unused amount to the Estate of {dead} at the address above.
[kind=util] **Please take this name off** your mailing lists and automatic renewals.
Please also report the death to the credit bureaus if you report to them, and give me the name of one person I can call.
Thank you for your help.
Sincerely,
+sign executor | {exec}, {title} of the Estate of {dead}
Enclosed: death certificate, court papers
`;
