export default String.raw`
slug: foia-request
title: Ask a *federal agency* for records
name: FOIA request letter
also: Freedom of Information Act request, FOIA letter template, federal records request, FBI file request, FOIA fee waiver letter, expedited FOIA request, Privacy Act request
use: Asks a federal agency for its records, narrow enough to be answered, with the fee and the format settled up front.
kind: letter
area: litigation
when: You want documents from the EPA, the FBI, the VA or any other federal agency.
not: The records belong to a state, a city, a school or the police. Use the [public-records-request]. For your own immigration file, use the [immigration-records-request].
sign: Anyone can ask: you don't have to be a citizen, or say why.
state: 20 working days | is the limit to answer, and agencies often take much longer. If they miss it, you can go straight to court.
state: Congress, the courts and the White House staff | aren't covered.
state: Look first | many agencies already post what people ask for most, in an online "reading room."
law: The Freedom of Information Act | 5 U.S.C. § 552 | https://www.law.cornell.edu/uscode/text/5/552
law: Records about yourself | 5 U.S.C. § 552a | https://www.law.cornell.edu/uscode/text/5/552a
law: Every agency's address, and the online form | FOIA.gov | https://www.foia.gov/
q: What does it cost? | Usually nothing for an ordinary person: the first two hours of search and 100 pages are free. Companies pay for more.
q: They blacked out half of it. Can I fight that? | Yes. Appeal within the time that the letter gives you, at least 90 days. Say which parts you doubt, and why.
q: How do I get a faster answer? | Ask for less. One office, one kind of record and a few months beats "everything about."
with: public-records-request, immigration-records-request, irs-penalty-letter, medical-records-request
---
@ You
me: Your name, address and email | Miriam Tate\n240 Orchard Lane\nAsheville, NC 28801\nmiriam.tate@mail.example | lines
signer: Who signs | Miriam Tate
date: Date | 2027-01-25 | date
@ The agency
to: Agency, and its FOIA office | U.S. Environmental Protection Agency\nNational FOIA Office\n1200 Pennsylvania Avenue NW\nWashington, DC 20460 | lines
@ What you want
list: Each record | Reports of inspections at the Carver Mill site, 18 River Road, Asheville, North Carolina.\nLetters and emails between EPA Region 4 and Carver Mill, Inc. about those inspections. | lines
from: From | 2024-01-01 | date
until: To | 2026-12-31 | date
where: Offices that probably have them | EPA Region 4 in Atlanta, and its Superfund division | long
mine? Are they about you? | *no: No | yes: Yes
@ Who you are
who? How should they charge you? | *plain: As an ordinary person | news: As a journalist | school: For a school or research | work: For a business
outlet: Your newspaper, station or school | the Mountain Ledger
fee: Most you'll pay without being asked | 25 | money
free? Do you want the fee dropped? | *yes: Yes | no: No
public: How the public gains | The site is next to a park and a school. I'll share what I get with the neighborhood association, free of charge. | long
fast? Do you need it quickly? | *no: No | yes: Yes
hurry: Why it's urgent | The public hearing on the site's permit is on March 15. | long
---
{me}
{date}
{to}
**Freedom of Information Act request**
To the FOIA officer:
Under the Freedom of Information Act, 5 U.S.C. § 552, please send me these records, dated from {from} to {until}:
1) {list}
They're probably held by {where}.
[mine=yes] These records are about me, so please also treat this as a request under the Privacy Act, 5 U.S.C. § 552a. My proof of identity is enclosed.
> Ask for records, not answers. "The inspection reports for 2025" works. "Why wasn't the site cleaned up?" doesn't.
### Format
Please send them by email, in the form in which you keep them. If some are ready before others, send those first.
### Fees
[who=plain] I'm an individual, and this isn't for a business.
[who=news] I'm a representative of the news media, with {outlet}, and I'm asking in order to report the news.
[who=school] I'm asking for {outlet}, for scholarly research and not for a business.
[who=work] This request is for a business.
[free=yes] Please waive the fees, because the public gains from this and I don't. {public}
If it will cost more than **{fee}**, tell me before you start.
[fast=yes] ### Please hurry
[fast=yes] I'm asking for expedited processing. {hurry} I certify that this is true, to the best of my knowledge.
[fast=yes] > You have to certify that your reason is true, and the reasons that count are narrow: a danger to someone's life or safety, or a journalist's need to inform the public now.
### If you hold something back
Please send me everything that can be separated from it, name the exemption for each part, and tell me how to appeal.
The law gives you 20 working days to answer. If my request is too broad, please call or write, and I'll narrow it.
Thank you,
+sign me | {signer}
`;
