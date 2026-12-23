export default String.raw`
slug: caregiver-agreement
title: Home *caregiver* agreement
name: Home caregiver agreement
also: personal care agreement, family caregiver contract, elder care contract, home health aide agreement, life care contract
use: A family pays someone, often a relative, to look after an older or disabled adult at home.
kind: contract
area: employment
when: A relative or a private aide will be paid for regular care at home.
when: Your parent may need Medicaid one day, and payments to family need to be on paper.
not: An agency sends the aide. The agency is the employer and has its own contract.
not: The care is for a child. Use the [nanny-agreement].
sign: The person receiving care signs, or their agent under a power of attorney. The caregiver signs. If the agent is also the caregiver, get a lawyer's advice first.
state: Every state's Medicaid program | looks back, usually five years, at money given away. Payments to family under a written, signed agreement at a fair rate, for work done after it's signed, usually aren't treated as gifts.
law: Household employees and tax | IRS Publication 926 | https://www.irs.gov/publications/p926
law: Money given away before applying for Medicaid | 42 U.S.C. § 1396p(c) | https://www.law.cornell.edu/uscode/text/42/1396p
law: Overtime and care at home | 29 C.F.R. § 552.109 | https://www.law.cornell.edu/cfr/text/29/552.109
q: Can I be paid to care for my own mother? | Yes. Put it in writing first, charge what an aide in your area would, keep a record of your hours, and report the income. Don't pay yourself for past care.
q: What's a fair rate? | Call two home care agencies and ask. Write down who you called, the date and the price, and keep that with the agreement.
with: power-of-attorney, health-care-proxy, nanny-agreement
---
@ Who
person: Person receiving care | Harriet Vance
address: Where they live | 208 Sycamore Street, Galesburg, IL 61401
signer? Who signs for them | *self: They sign for themselves | agent: Their agent under a power of attorney
agent: Agent's name | Paul Vance
caregiver: Caregiver | Donna Vance
relation: Relation to the person | daughter
start: First day | 2027-03-01 | date
@ The care
tasks: What the caregiver does | Help with bathing, dressing and getting around\nCook three meals a day and keep the kitchen clean\nRemind them to take medicines, and note each time\nDrive to doctors and shops | lines
hours: Days and hours | Monday to Friday, 9:00 a.m. to 2:00 p.m.
cover: Who fills in when the caregiver is away | Prairie Home Aides, (555) 010-0184
@ The pay
rate: Hourly pay | $21.00
basis: How you know that's fair | quotes from two local agencies in February 2027, at $27 and $29 an hour | long
payday: Payday | every other Friday
---
# Home caregiver agreement
{person} is hiring {caregiver}, their {relation}, to care for them at home at {address}, starting {start}. This agreement covers only care given from that day on.
> The last sentence matters. Paying now for care already given is usually treated as a gift.
## The care {#care}
a) The caregiver will:
- {tasks}
b) The hours are {hours}. More hours need a yes from {signer=self:{person}}{signer=agent:{agent}} first.
c) The caregiver won't do anything that needs a nurse's license, or handle {person}'s money, unless someone with the authority has agreed in writing.
## Respect {#respect}
{person} makes their own decisions about food, clothes, visitors, privacy and care, as far as they're able. The caregiver will help them do what they can for themselves.
## Pay {#pay}
a) The caregiver is paid {rate} for each hour worked, on {payday}, and overtime when the law asks for it. The rate is based on {basis}.
b) Payment is by check or bank transfer, never cash. It comes from {person}'s own money.
c) The caregiver is a household employee. Taxes will be withheld and paid as the law requires, and the caregiver will report the income.
d) {person} repays gas, parking and things bought for them, with receipts.
## Keeping a record {#record}
The caregiver will fill in the daily record in Attachment A, and sign it each week. Both keep a copy.
> If Medicaid ever asks, this record is the proof. Ten minutes a week can be worth thousands.
## Health and emergencies {#health}
a) The family will give the caregiver a list of medicines, allergies, doctors and the people to call, and copies of the health care papers.
b) In an emergency the caregiver calls 911, then the family. They'll tell the family about any fall, new bruise, missed medicine or change in mood the same day.
## Time off {#off}
The caregiver will give at least a week's notice of planned time off. {cover} fills in when they can't come.
## Ending it {#ending}
Either may end this with two weeks' written notice, or at once if someone isn't safe. It ends by itself if {person} dies, or moves somewhere that gives the same care. The caregiver is paid for the time worked up to then.
This is the whole agreement. Changes count when both have signed them. The law of the state where {person} lives applies.
[signer=self] +sign person | {person}
[signer=agent] +sign person | {person}, by {agent}, agent under a power of attorney
+sign caregiver | {caregiver}
=== Daily record {#daily}
|| Date | Time in | Time out | What was done | Initials
| | | | |
| | | | |
| | | | |
| | | | |
| | | | |
| | | | |
| | | | |
Hours this week: ________
+sign caregiver | {caregiver}
`;
