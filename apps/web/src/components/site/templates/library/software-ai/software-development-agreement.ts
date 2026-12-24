export default String.raw`
slug: software-development-agreement
title: Software *development* agreement
name: Software development agreement
also: app development contract, web development agreement, custom software contract, developer agreement, mobile app contract, game developer contract
use: Hires a developer or studio to build software for you, in stages you can test before you pay for them.
kind: contract
area: business
when: You're paying someone to build an app, a website or a system made for you.
not: You're buying something ready made. Use the [saas-agreement] or the [software-license].
not: It's a few days of work by one person. The [independent-contractor-agreement] is enough.
sign: Someone with authority signs for each side, before the first line of code is written.
state: California | may treat a person as your employee for some purposes if the contract calls their work "made for hire". This agreement has them assign the rights to you, which works everywhere.
law: Written work made to order isn't automatically yours | 17 U.S.C. § 101 | https://www.law.cornell.edu/uscode/text/17/101
law: A transfer of copyright must be in writing and signed | 17 U.S.C. § 204 | https://www.law.cornell.edu/uscode/text/17/204
q: Fixed price or by the hour? | A fixed price for each stage works when you can describe the result. Pay by the hour when you're still finding out what you need, with a limit for each month.
q: Do we own the code once we've paid? | Not by paying alone. The developer has to assign it to you in writing, which this agreement does stage by stage.
q: What about code an AI tool wrote? | Ask to be told. Purely machine-made code may have no copyright at all, and some tools can repeat other people's code. Point (d) under who owns the work covers it.
with: statement-of-work, change-order, mutual-nda
---
@ Who
client: Client | Ferndale Farmers Market Association
client_address: Client's address | 9 Depot Square, Ferndale, WA 98248 | long
contractor: Developer | Lantern & Loom Studio, LLC
contractor_address: Developer's address | 2210 Cornwall Avenue, Bellingham, WA 98225 | long
date: Start date | 2027-02-15 | date
@ What gets built
product: What it is | a website and phone app where shoppers order from market stalls and pick up on Saturdays | long
must: What it must do | Let each stall list its goods and change prices\nTake card payments through the Client's own payment account\nGive each shopper a pickup time and a reminder\nWork for people who use a screen reader | lines
@ Stages
s1: Stage 1 | Designs for every screen, agreed
d1: Stage 1 is due | 2027-03-19 | date
p1: Price for stage 1 | 8000 | money
s2: Stage 2 | A working version tested by three stalls
d2: Stage 2 is due | 2027-05-14 | date
p2: Price for stage 2 | 18000 | money
s3: Stage 3 | The finished app, live and in both app stores
d3: Stage 3 is due | 2027-06-25 | date
p3: Price for stage 3 | 12000 | money
@ Afterwards
rate: Hourly rate for extra work | 140 | money
test: Days to test each stage | 10 | number
fix: Days of free fixes after launch | 90 | number
cap: The most either side can owe | the total price of all three stages | long
---
# Software development agreement
This agreement starts on {date}. It is between **{client}** of {client_address} (the **"Client"**) and **{contractor}** of {contractor_address} (the **"Developer"**).
## What gets built {#build}
a) The Developer will design and build {product} (the **"Software"**). It must:
- {must}
b) The Client will answer questions and send what the Developer needs, such as pictures, prices and access to accounts, within five business days. If it's late, the dates move by the same number of days.
> Write what it must do and not how. "Take card payments" is a promise you can test. "User-friendly" isn't.
## Stages and price {#stages}
|| Stage | Due | Price
| {s1} | {d1} | {p1}
| {s2} | {d2} | {p2}
| {s3} | {d3} | {p3}
a) The Developer invoices each stage when the Client accepts it. Invoices are due in 15 days.
b) If a stage is more than 30 days late and it's not the Client's doing, the Client may end this agreement and pay only for the stages it accepted.
> Keep the last stage worth enough that finishing matters to both sides.
## Testing {#testing}
a) The Client has {test} business days to test each stage and either accept it or send one list of what doesn't match this agreement.
b) The Developer fixes that list at no charge, and the Client tests again. If it still doesn't match after two tries, the Client may ask for another try, or end this agreement and pay for the stages it accepted.
c) A stage counts as accepted if the Client says nothing for {test} business days after a written reminder, or starts using it with the public.
## Changes {#changes}
New ideas are welcome, but none of them is free by accident. The Developer writes down what a change will cost and how many days it adds, at {rate} an hour, and starts on it once the Client agrees in writing.
## Who owns the work {#ownership}
a) When the Client pays for a stage, the Developer assigns to it all rights in what was made in that stage, including the code, the designs and the copyright. The Developer will sign whatever paper is needed to show this.
b) The Developer keeps tools and code it already had or that aren't special to this job. The Client gets a permanent, free license to use, change and copy any of those that end up in the Software.
c) The Developer may use open source code. It will give the Client a list with each license, and ask first before using any whose license would make the Client publish its own code.
d) The Developer will say which parts were written mostly by an AI tool, will check them as carefully as its own work, and won't put the Client's private information into a tool that learns from it.
> Without point (a) you'd own a copy of the software and the developer would own the software.
## Handing it over {#handover}
With each stage, and whenever asked, the Developer gives the Client the full source code, the design files, and written steps to build and run the Software. Accounts for hosting, app stores, payments and the web address are opened in the Client's name from the first day.
> Insist on your own accounts. Most stories about an app held hostage are about whose name was on the account.
## After launch {#after}
a) For {fix} days after the Client accepts the last stage, the Developer fixes, at no charge, anything that doesn't work as this agreement says.
b) After that the Developer helps at {rate} an hour, if the Client asks.
## Promises {#promises}
The Developer promises that the work will be its own or properly licensed, that it will be done with the care a good professional takes, that it will hold no hidden way in and nothing meant to stop it working, and that it will follow well-known security practice, including keeping passwords and card numbers out of the code.
+confidential
+independent
+indemnity
+liability
## Ending it early {#ending}
Either party may end this agreement with 15 days' written notice. The Client then pays for accepted stages and for the work done on the current one, up to that stage's price, and gets everything made so far.
+disputes Washington | the state courts in Whatcom County, Washington
+general
+sign client | {client} | by
+sign developer | {contractor} | by
`;
