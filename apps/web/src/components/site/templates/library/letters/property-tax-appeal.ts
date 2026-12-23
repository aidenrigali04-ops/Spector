export default String.raw`
slug: property-tax-appeal
title: *Property tax* appeal letter
name: Property tax appeal letter
also: property tax protest letter, appeal property assessment, assessment appeal letter, lower property taxes letter, tax grievance letter, home overassessed letter
use: Tells the assessor that your home is valued too high, and shows it with sales of homes like yours.
kind: letter
area: real-estate
when: You got a new assessment and it's more than your home would sell for, or more than your neighbors' for the same house.
not: You agree with the value, but can't pay. Ask the tax office about a payment plan, or a break for older owners or veterans.
sign: The owner. Many places want their own form: attach this to it.
state: Texas | protest by May 15, or 30 days after the notice was sent, whichever is later.
state: California | file between July 2 and September 15. In some counties it's November 30.
state: New York | the fourth Tuesday in May in most towns. Cities and some counties set their own day.
state: Florida | 25 days after the notice in August was mailed.
law: Texas | Tex. Tax Code § 41.44 | https://statutes.capitol.texas.gov/Docs/TX/htm/TX.41.htm#41.44
law: California | Cal. Rev. & Tax. Code § 1603 | https://california.public.law/codes/revenue_and_taxation_code_section_1603
law: New York | N.Y. Real Prop. Tax Law § 524 | https://newyork.public.law/laws/n.y._real_property_tax_law_section_524
law: Florida | Fla. Stat. § 194.011 | https://m.flsenate.gov/Statutes/194.011
q: Could my taxes go up because I asked? | It's rare. Look first: if your home is assessed for less than it's worth, leave it alone.
q: Do I need to hire someone? | Not for most homes. Companies that do it take a share of what you save, often a third or more.
q: What wins? | Mistakes. A bathroom that isn't there, or 300 square feet too many. Ask for your property record card and check every line.
with: public-records-request, hoa-dispute-letter, home-purchase-agreement, claim-notice-letter
---
@ You
me: Your name and address | Walter and Ines Cho\n8114 Bluebonnet Lane\nAustin, TX 78745 | lines
signer: Who signs | Ines Cho
phone: Phone and email | (555) 010-0186, ines.cho@mail.example
date: Date | 2027-05-03 | date
@ The office
to: Assessor or appeal board | Travis Appraisal Review Board\n850 East Anderson Lane\nAustin, TX 78752 | lines
parcel: Property or parcel number | 0418220731
year: Tax year | 2027
@ The value
theirs: Their value | 612000 | money
yours: What you think it's worth | 538000 | money
wrong: Mistakes in their record, or "none" | It lists 2,140 square feet. The house has 1,890, and the garage was never turned into a room. | long
state: Problems that lower the value | The foundation has moved, with a repair estimate of $18,500. The roof is from 2006. | long
@ Homes like yours that sold
one: First: address, size, date and price | 8023 Bluebonnet Lane, 1,910 sq. ft., sold February 2027, $529,000
two: Second | 7940 Larkspur Drive, 1,850 sq. ft., sold November 2026, $535,000
three: Third | 8301 Verbena Court, 1,960 sq. ft., sold January 2027, $548,000
---
{me}
{phone}
{date}
{to}
**Appeal of the {year} value for property {parcel}**
To whom it may concern:
I'm appealing the value of my home for {year}. **You've valued it at {theirs}. I believe it's worth {yours}.** Please schedule a hearing if we can't settle it before then.
### Your record is wrong
{wrong}
> Lead with mistakes of fact. Nobody has to use judgment to fix the square footage.
### Its condition
{state}
### What homes like it sold for
|| Home, size, date and price |
| {one} |
| {two} |
| {three} |
> Pick sales from the months before the valuation date, close by, and close in size and age. Three good ones beat ten loose ones.
### What I'm asking for
a) Change the value to {yours}.
b) Fix the mistakes in the record.
c) Send me the sales and the notes that you used, before any hearing.
I'm enclosing photos, the repair estimate and the sales listings.
Sincerely,
+sign owner | {signer}
> Bring three copies of everything to the hearing. You'll have about 15 minutes, so start with your best sale.
`;
