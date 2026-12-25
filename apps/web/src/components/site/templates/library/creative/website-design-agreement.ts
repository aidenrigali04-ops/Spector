export default String.raw`
slug: website-design-agreement
title: *Website design* agreement
name: Website design agreement
also: web design contract, website development agreement, web developer contract, freelance web designer agreement, website redesign contract, Squarespace or WordPress website contract
use: Hires a designer or developer to make a website, with set pages, rounds of changes and a handover.
kind: contract
area: business
when: You're building a site for a client, or paying someone to build yours.
not: It's an app or custom software. Use the [software-development-agreement].
sign: The designer and the client, before work starts.
state: California, New York, Illinois and others | give freelancers a right to a written contract and to pay within 30 days, or by the date it sets.
law: Who owns it if nobody says so in writing | 17 U.S.C. § 204 | https://www.law.cornell.edu/uscode/text/17/204
law: Websites and people with disabilities | U.S. Department of Justice, Guidance on Web Accessibility | https://www.ada.gov/resources/web-guidance/
q: Who should own the web address? | The client, always, in an account of its own. When a designer registers it as a favor, the client can lose its address, and its email with it.
q: What makes these go over budget? | Words and pictures that arrive late, and "one more small thing." The two parts on the client's side and on extra work deal with both.
q: Does it have to work for blind visitors? | A business open to the public should assume so. Lawsuits over sites that screen readers can't use are common, and building it right costs far less than fixing it later.
with: software-development-agreement, logo-design-agreement, website-terms, privacy-policy
---
@ Who
designer: Designer or developer | Juniper Lane Studio, LLC
designer_address: Their address and email | 51 Prospect Street, Portland, ME 04101, hello@juniperlane.example | long
client: Client | Foxglove Bakery, LLC
client_address: Client's address and email | 210 South Lamar, Austin, TX 78704, nadia@foxglove.example | long
start: Start date | 2027-03-01 | date
@ The site
pages: What will be built | Home, menu, catering, about and contact pages\nAn order form for catering\nA menu the bakery can change by itself | lines
tool: What it's built with | WordPress, on the Client's own hosting
rounds: Rounds of changes at each step | 2 | number
steps: Steps and dates | Plan of the pages: March 12, 2027\nDesign of the home page: March 26, 2027\nWorking site to test: April 23, 2027\nLaunch: May 7, 2027 | lines
not_in: What isn't included | writing, photography, a logo and paid ads | long
@ The money
price: Price | 6500 | money
pay: When it's paid | a third at the start, a third when the home page design is approved, and a third at launch
rate: Hourly price of extra work | 110 | money
@ Afterwards
fix: Days of free fixes after launch | 30 | number
care? Looking after it later | *no: The client does it | yes: The designer, for a monthly fee
monthly: Monthly fee, if there is one | 150 | money
---
# Website design agreement
**{designer}** (the **"Designer"**), of {designer_address}, will build a website for **{client}** (the **"Client"**), of {client_address}, starting on {start}.
## What gets built {#built}
- {pages}
It will be built with {tool}. This isn't included: {not_in}.
> List pages, not wishes. "A modern site" can go on forever. Five named pages can be finished.
## Steps {#steps}
- {steps}
a) The Client may ask for {rounds} rounds of changes at each step, each in one list from one person.
b) A step is approved when the Client says so in writing, or hasn't answered within seven days after a reminder. Changing an approved step is extra work.
## The Client's side {#client-side}
The Client will send its words, pictures, logo and passwords by the date each step needs them, and promises that it's allowed to use them. If they come late, the dates move by at least as long. If nothing comes for 30 days, the Designer may bill for the work done and pause.
> More websites are late because of missing words than because of missing code.
## Price {#price}
a) The price is {price}, paid like this: {pay}. Invoices are due in 14 days.
b) Extra work costs {rate} an hour, and starts only once the Client has said yes in writing to an estimate.
c) Hosting, fonts, plug-ins and stock pictures are paid by the Client, who approves each one first.
## What it has to do {#quality}
At launch the site will:
- work in current versions of the main browsers, on phones and on computers
- meet the Web Content Accessibility Guidelines, version 2.1, level AA, in everything the Designer builds
- have no known security holes, and use no plug-in that its maker has stopped looking after
The Designer will fix anything that isn't so for {fix} days after launch, for free. That doesn't cover changes someone else makes.
## Who owns what {#own}
a) **The Client owns its web address, hosting and accounts**, in its own name and with its own passwords, from the first day.
b) When the last payment arrives, the Designer assigns the finished design and the code written for this site to the Client. Drafts the Client didn't pick stay with the Designer.
c) The Designer keeps its own tools and code it uses on every job, and lets the Client use them in this site forever. Plug-ins, fonts and stock pictures come with their own licenses.
d) If the Designer used AI to make any of it, it will say which parts.
e) The Designer may show the site in a portfolio.
## Afterwards {#care}
[care=no] The Designer will hand over every password and a one-page guide. After that, looking after the site is the Client's job.
[care=yes] For {monthly} a month the Designer will install updates, keep daily backups, and make up to one hour of small changes. Either side may stop this with 30 days' notice.
> {care=no:A site nobody updates gets broken into, usually within a year or two. Put a monthly reminder in somebody's calendar.}{care=yes:Ask where the backups are kept, and try restoring one.}
## Ending early {#ending}
Either side may end this with 14 days' written notice. The Client pays for the work done, and gets it, finished or not.
## If something goes wrong {#wrong}
Neither side owes the other for lost profits, or more than the price of this agreement, except for using something without permission, sharing private information, or harm done on purpose.
+general
+law Maine | the state courts in Cumberland County, Maine
+sign designer | {designer} | by
+sign client | {client} | by
`;
