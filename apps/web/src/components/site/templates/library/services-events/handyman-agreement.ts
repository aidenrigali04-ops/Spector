export default String.raw`
slug: handyman-agreement
title: *Handyman* agreement
name: Handyman agreement
also: handyman contract, small job contract, home repair agreement, odd jobs contract, honey do list contract, repair work agreement
use: A one-page deal for a list of small jobs: the price, the parts, and what happens when they open up the wall.
kind: contract
area: business
when: A few small repairs need doing, none of them big enough for a general contractor.
not: It's a remodel, or anything that needs a permit. Use the [home-improvement-contract].
sign: The client and the handyman.
state: California | without a contractor's license, a job has to stay under $1,000, parts included, and need no permit or helper.
state: Other states | set their own limits: about $1,000 in Arizona, and $2,500 in Florida. Electrical, plumbing and gas work usually needs a license at any price.
state: Homes built before 1978 | disturbing old paint for pay takes a lead-safe certification.
law: One state's limit for small jobs | Cal. Bus. & Prof. Code § 7048 | https://california.public.law/codes/business_and_professions_code_section_7048
law: Lead paint in older homes | EPA, Renovation, repair and painting | https://www.epa.gov/lead/lead-renovation-repair-and-painting-program
q: By the hour or by the job? | By the job, for things that can be seen. By the hour, with a limit, for "find out why it leaks."
q: Should I pay up front? | For parts, yes, with a receipt. For the work, when it's done.
with: home-improvement-contract, contractor-demand, house-cleaning
---
@ The people
fixer: Handyman | Otis Calloway, Calloway Home Repair
client: Client | Mei-Ling Prescott
where: Address | 2218 Dudley Street, Phoenix, AZ 85008
built? Was the home built before 1978? | no: No | *yes: Yes
date: Date | 2027-04-19 | date
@ The jobs
list: Each job, with its price | Rehang the back door and replace the weather strip: $140\nPatch and paint two holes in the hall: $120\nReplace the kitchen faucet that the client bought: $130\nFix the gate latch: $45 | lines
when: Done on | April 24, between 9 a.m. and 3 p.m.
@ The money
total: Total for the jobs | 435 | money
parts: Parts, no more than | 120 | money
hour: Extra work, by the hour | 65 | money
ask: Ask before extra work over | 75 | money
@ After
good: Days that the work is guaranteed | 90 | number
---
# Handyman agreement
**{fixer}** (the **"Handyman"**) will do these jobs for **{client}** (the **"Client"**) at {where}. This is dated {date}.
## The jobs {#jobs}
- {list}
**When:** {when}. The Handyman brings the tools, protects the floor, and cleans up.
> Number the jobs on a piece of tape and stick one on each. It's the fastest way to be sure that you mean the same hole.
## The price {#price}
a) The jobs cost **{total}**, plus parts of no more than {parts}, at what they cost, with receipts.
b) The Client pays when the work is done and both have looked at it. If parts are over $100, the Client pays for those first.
## Surprises {#surprise}
If the Handyman finds something else, such as rot, mold, bad wiring or a pipe where nobody expected one, the work stops there. **Nothing extra that costs more than {ask} happens without a yes by text or email.** Extra work costs {hour} an hour.
> A text is enough: "Found rot behind the door, two more hours and $40 of wood, okay?" and "Okay."
## What the Handyman won't do {#limits}
a) Anything that needs a permit or a license that the Handyman doesn't have. That usually means new wiring, gas, moving pipes, and the roof.
[built=yes] b) This home was built before 1978, so old paint may contain lead. The Handyman won't sand, scrape or cut more than a few square inches of painted surface without the lead-safe certification, and shows it when asked.
[built=no] b) If the Handyman comes across something that could be asbestos, the work stops.
## Fixing it if it fails {#good}
If something that the Handyman did fails within {good} days, the Handyman fixes it free. That doesn't cover parts that the Client bought, or ordinary wear.
## Being careful {#care}
a) The Handyman pays for what they break, carries liability insurance, and shows proof when asked.
b) The Client keeps children and pets away from the work, and says where the water and the power shut off.
c) The Handyman is an independent business and pays their own taxes.
+disputes Arizona | the state courts in Maricopa County, Arizona
+sign client | {client}
+sign handyman | {fixer}
`;
