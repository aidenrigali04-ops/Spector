export default String.raw`
slug: donor-receipt
title: *Thank* a donor, and give a receipt
name: Donation receipt letter
also: charitable donation receipt, donation acknowledgment letter, tax receipt for donation, 501(c)(3) donation receipt, in-kind donation receipt, thank you letter to donor, gala ticket receipt
use: Thanks a donor and gives them what they need for their taxes, for money, goods, a car or a gala ticket.
kind: letter
area: tax
when: Someone has given your charity $250 or more, or paid more than $75 and got something back.
not: The gift comes with conditions, or in yearly parts. Put it in a [gift-agreement] first, and send this each time money arrives.
sign: Anyone the charity has authorized. An email or a printed letter without a signature counts too.
state: When | before the donor files their return, or the due date if that's sooner. Most charities send one the same week, and a yearly summary in January.
state: Never state the value of goods | describe them, and leave the number to the donor. You aren't allowed to vouch for it.
state: Florida and Pennsylvania | want their own words on receipts and appeals. They're below, to copy into the last blank. Other states may want a line too.
law: No deduction for $250 or more without this | 26 U.S.C. § 170(f)(8) | https://www.law.cornell.edu/uscode/text/26/170
law: What the letter has to say | IRS, written acknowledgments | https://www.irs.gov/charities-non-profits/charitable-organizations/charitable-contributions-written-acknowledgments
law: When the donor got something back | 26 U.S.C. § 6115 | https://www.law.cornell.edu/uscode/text/26/6115
law: Florida's words | Fla. Stat. § 496.411 | https://m.flsenate.gov/Statutes/496.411
law: Pennsylvania's words | Pennsylvania Department of State, Charities | https://www.pa.gov/agencies/dos/programs/charities
law: Donated goods worth over $500 | IRS, Form 8283 | https://www.irs.gov/forms-pubs/about-form-8283
q: What if we forget the line about goods and services? | The donor can lose the whole deduction, even for a real gift. Courts have thrown out gifts of millions over that one sentence.
q: Someone gave their time. Can we write a receipt for it? | Thank them warmly, but time isn't deductible. What they spent on supplies or driving can be.
q: They bought a gala ticket. How much is deductible? | The price, less what the evening was worth. A $200 ticket with a $60 dinner is a $140 gift.
q: What does Florida want it to say? | "A COPY OF THE OFFICIAL REGISTRATION AND FINANCIAL INFORMATION MAY BE OBTAINED FROM THE DIVISION OF CONSUMER SERVICES BY CALLING TOLL-FREE WITHIN THE STATE. REGISTRATION DOES NOT IMPLY ENDORSEMENT, APPROVAL, OR RECOMMENDATION BY THE STATE." Add the division's number, 1-800-435-7352, its website, fdacs.gov, and your registration number.
q: And Pennsylvania? | "The official registration and financial information of (your legal name) may be obtained from the Pennsylvania Department of State by calling toll-free, within Pennsylvania, 1-800-732-0999. Registration does not imply endorsement."
with: gift-agreement, grant-agreement, nonprofit-bylaws, volunteer-agreement
---
@ The charity
org: Name | Riverside Community Garden Association
org_at: Address | 340 Mill Street, Eugene, OR 97401
ein: Tax number (EIN) | 93-0000000
signer: Who signs | Alma Reyes
role: Their role | Board chair
date: Date | 2027-05-03 | date
@ The donor
to: Name and address | Vincent and Laura Amadi\n611 Skyline Boulevard\nEugene, OR 97405 | lines
dear: Name in the greeting | Vincent and Laura
@ The gift
what? What did they give? | *cash: Money | goods: Goods | car: A car, boat or plane | ticket: They paid for a ticket, a dinner or an auction item
on: Day you got it | 2027-04-28 | date
amount: Amount | 500 | money
how: How it came | by check no. 2210
goods: What they gave: describe it, and don't value it | six cedar raised-bed kits, four by eight feet, new, and 40 bags of compost | long
car: Year, make, model and VIN | 2014 Fenwick Traveler, VIN 5FT4K82C9EB014477
back: What they got in return | dinner for two at the Harvest Supper
worth: What that was worth | 120 | money
@ What it does
use: What this gift makes possible | pays for a season of seeds and tools for the children's plot at Alder Street School | long
note: Your state's registration line, if it has one | A copy of our registration and our latest financial report is available from us at the address above. | long
---
{org} // {org_at}
{date}
{to}
Dear {dear}:
[what=cash] **Thank you for your gift of {amount}.** It {use}.
[what=goods] **Thank you for {goods}.** It {use}.
[what=car] **Thank you for giving us your car.** It {use}.
[what=ticket] **Thank you for coming, and for giving.** What you paid {use}.
> Say what it does, not what you are. "Seeds for 60 children" gets a second gift. "Furthering our mission" doesn't.
### For your taxes
|| | Your gift
| Charity | {org}, a 501(c)(3) organization
| Tax number | {ein}
| Date received | {on}
[what=cash] | Amount | {amount}, {how}
[what=goods] | What you gave | {goods}
[what=car] | What you gave | {car}
[what=ticket] | You paid | {amount}, {how}
[what=ticket] | You received | {back}, worth about {worth}
[what=cash,goods] **No goods or services were provided in exchange for this gift.**
[what=cash,goods] > That sentence is the one that the tax law asks for. If you gave them even a dinner, choose "ticket" instead and say so.
[what=goods] We can't tell you what it's worth. If you claim more than $500 for goods this year, you'll need Form 8283, and for more than $5,000 usually an appraisal as well.
[what=car] No goods or services were provided in exchange for this gift. If you claim more than $500, you'll also need Form 1098-C, which we'll send within 30 days after we sell the car, or after today if we keep it.
[what=ticket] You can normally deduct only the part above {worth}. That's our good faith estimate of what you received.
{note}
Please keep this letter with your tax papers. With thanks from all of us,
+sign signer | {signer}
{role}
`;
