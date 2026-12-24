export default String.raw`
slug: invention-disclosure
title: Write down your *invention*
name: Invention disclosure form
also: inventor's notebook page, patent disclosure form, invention record, record of invention, patent attorney intake form, idea record
use: Records what you invented, when, with whom and who has seen it: the facts that a patent lawyer asks for first.
kind: form
area: intellectual-property
when: You've worked something out, and want to talk to a patent lawyer or tell your employer.
not: You want someone to keep it secret while you show it to them. Use the [mutual-nda] first.
sign: Every inventor, on every page, with a witness who understands it and didn't help to invent it.
state: The clock | in the United States you have one year after you first publish, sell or offer it to file for a patent. In most other countries you have no time at all: file before you show it.
state: First to file | wins. This form proves what you did, but it doesn't reserve a place in line. A provisional application does, for 12 months.
state: Government money | brings duties to report the invention, and it can give the government a license.
law: What counts as already public, and the one-year grace period | 35 U.S.C. § 102 | https://www.law.cornell.edu/uscode/text/35/102
law: A provisional application holds your place for 12 months | U.S. Patent and Trademark Office | https://www.uspto.gov/patents/basics/apply/provisional-application
law: Inventions made with federal money | 35 U.S.C. § 202 | https://www.law.cornell.edu/uscode/text/35/202
q: Does mailing this to myself protect me? | No. A "poor man's patent" is a myth. Keep the form because it helps your lawyer and settles who invented what.
q: Who counts as an inventor? | Someone who thought of part of what's new. Someone who only built it, tested it or paid for it doesn't.
q: Is it safe to put it into an AI chatbot? | Treat that as telling a stranger, unless the terms promise to keep it private and not to learn from it.
with: mutual-nda, technology-assignment, patent-license, employee-confidentiality-agreement
---
@ The invention
name: A plain name for it | A bicycle light that charges from the turning wheel without touching it | long
date: Date of this form | 2027-03-03 | date
who: Each inventor: name, address and citizenship | Farah Siddiqui, 88 Canal Street, Lowell, MA 01852, United States\nBen Oduya, 14 Merrimack Avenue, Lowell, MA 01854, United Kingdom | lines
gave: What each one thought of | Farah: the split magnet ring. Ben: the circuit that keeps the light from flickering at low speed. | long
@ What it does
problem: The problem it solves | Dynamo lights slow the bike down and flicker at walking speed. Battery lights run out. | long
now: How people solve it today, and what's wrong with that | A bottle dynamo rubs on the tire. A hub dynamo means a new wheel. | long
how: How yours works, step by step | A ring of small magnets clips to the spokes.\nA coil on the fork sits 4 millimeters away from it.\nAs the wheel turns, the coil charges a small capacitor.\nThe circuit feeds the light evenly, even at walking speed. | lines
new: What's new about it, in one sentence | The ring is split into two halves of different pitch, so the pull never adds up and the wheel doesn't feel it. | long
else: Other ways it could be built | One wider ring, a coil on the frame instead of the fork, or a battery in place of the capacitor. | long
@ Dates that matter
thought: First thought of it | 2026-08-19 | date
drew: First written down or drawn | 2026-08-21 | date
built: First built and working | 2026-12-05 | date
@ Who has seen it
shown? Has anyone outside seen it? | *no: No, or only under an NDA | yes: Yes
seen: Who, when, and what they saw | We showed a working one at the Lowell Makers' Fair on February 13, 2027. About 40 people saw it, and one posted a video. | long
sold? Has it been sold or offered for sale? | *no: No | yes: Yes
offer: When, to whom, and at what price | Emailed a price of $79 to Union Cycle on February 20, 2027. | long
@ Who else may have a claim
work: Employers, schools or clients since the first idea | Farah works for Merrimack Instruments. She built this at home, with her own tools. | long
money? Was there any grant or government money? | *no: No | yes: Yes
grant: Which grant, and its number | National Science Foundation small business grant 27-14402
---
^ **Invention disclosure**
^ Confidential: prepared to get legal advice
> Send this to your lawyer, and don't pass it around. Sent to a lawyer for advice, it can stay private even in a lawsuit.
### The invention
**{name}**
### The inventors
- {who}
**What each one added:** {gave}
### The problem, and what's done about it now
{problem}
{now}
### How it works
1) {how}
**What's new:** {new}
**Other ways to build it:** {else}
> The other ways matter. A patent that covers only the one you built is easy to walk around.
Attach drawings, photos, code, test results and notebook pages. Number each one, and write its date on it.
|| Attachment | What it shows | Its date
| 1 | ________________ | ________
| 2 | ________________ | ________
| 3 | ________________ | ________
### Dates
|| What happened | When | What proves it
| First thought of it | {thought} | ________________
| First written down or drawn | {drew} | ________________
| First built and working | {built} | ________________
### Who has seen it
[shown=no] Nobody outside the inventors has seen it, except people who first agreed in writing to keep it private.
[shown=yes] {seen}
[sold=no] It hasn't been sold, or offered for sale.
[sold=yes] {offer}
[shown=yes] > **Mark your calendar.** You have one year from the first public showing to file in the United States. In most other countries, the chance is already gone.
[sold=yes] > An offer for sale starts the one-year clock even when it was private and nobody bought.
### Who else might have a claim
{work}
[money=no] No grant or government money was used.
[money=yes] Paid for in part by {grant}.
### Already out there
List anything similar that you've found: patents, products, articles, videos.
|| What | Where you found it | How yours is different
| ________________ | ________________ | ________________
| ________________ | ________________ | ________________
> Don't leave out the one that worries you. Your lawyer has to tell the Patent Office about it, and it's better to plan around it now.
### Signed
Everything here is true, as far as each of us knows. {date}
+sign inventor1 | Inventor
+sign inventor2 | Inventor
**Witness.** I've read this and understood it. I didn't help to invent it.
+sign witness | Witness
`;
