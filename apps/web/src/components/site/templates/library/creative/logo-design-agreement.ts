export default String.raw`
slug: logo-design-agreement
title: *Logo and brand* design agreement
name: Logo and brand design agreement
also: logo design contract, brand identity contract, graphic design agreement, freelance designer contract
use: A designer makes a logo or a brand for a client, who owns it once it's paid for.
kind: contract
area: intellectual-property
when: You're buying or selling a logo, a brand or packaging.
not: You need a website or an app built as well. Use the [software-development-agreement].
sign: The designer and someone with authority at the client, before the first idea is shown.
law: A logo isn't on the list of works a client owns automatically | 17 U.S.C. § 101 | https://www.law.cornell.edu/uscode/text/17/101
law: Checking for similar trademarks before you choose | U.S. Patent and Trademark Office, Search our trademark database | https://www.uspto.gov/trademarks/search
q: Doesn't the client own the logo after paying? | Not automatically. Without a signed assignment, the designer usually keeps the copyright and the client has only permission to use it. This agreement assigns it.
q: Who checks that nobody else has a similar logo? | A designer can look for obvious copies. A real trademark search is a lawyer's job, and it's best done before the signs are printed.
with: trademark-assignment, copyright-assignment, independent-contractor-agreement
---
@ Who
contractor: Designer | Amara Nwosu
client: Client | Kettle & Crane Coffee, LLC
date: Date | 2027-01-25 | date
@ The work
makes: What the designer will make | A main logo and a small version\nTwo colors and two typefaces\nA one-page guide to using them | lines
ideas: First ideas to choose from | 3 | number
rounds: Rounds of changes | 2 | number
first: First ideas are due | 2027-02-15 | date
last: Final files are due | 2027-03-15 | date
@ The money
fee: Price | 2800 | money
hour: Hourly rate for anything extra | 90 | money
kill: Share of the price owed if the client stops, in percent | 50 | number
---
# Logo and brand design agreement
This agreement is made on {date} between **{client}** (the **"Client"**) and **{contractor}** (the **"Designer"**).
## The work {#work}
a) The Designer will make:
- {makes}
b) It goes like this:
|| Step | When
| The Client fills in a short questionnaire | within a week
| The Designer shows {ideas} ideas | {first}
| The Client chooses one and asks for changes, up to {rounds} rounds | within a week each time
| The Designer sends the final files | {last}
c) The Client names one person who collects everyone's comments and makes the decisions.
> One decision-maker saves more time than any other line in this agreement.
## Price {#price}
a) The price is {fee}: half when this is signed and half before the final files are sent.
b) Extra rounds and extra pieces cost {hour} an hour. The Designer says how long they'll take before starting.
c) Fonts, stock pictures and printing are extra. The Client buys font licenses in its own name.
## Who owns it {#ownership}
a) When the last payment arrives, the Designer assigns to the Client all rights in the final design it chose, including the copyright and the right to register it as a trademark.
b) The Designer keeps the ideas the Client didn't choose, and won't sell one to a competitor of the Client that looks like the final design.
c) The Designer may show the finished work in a portfolio once the Client has made it public.
> Until the last payment arrives, the client has no right to use the logo. That's usually enough to get an invoice paid.
## It's original {#original}
a) The Designer promises that the design is their own work, not copied, traced or bought from a stock library.
b) If the Designer used an AI tool to make any part of it, they'll say which part, because the Client may not be able to own that part.
c) The Designer will do a basic online search for logos that look alike. That isn't a trademark search. The Client is responsible for having one done before it relies on the design.
## Files {#files}
The Client gets files it can print at any size and use on screens, in color, black and white, and the working files.
+independent
## If the Client stops {#stopping}
The Client may stop at any time by saying so in writing. It then pays for the work done so far, and at least {kill} percent of the price. The Designer keeps all rights in what was made.
+law Wisconsin | the state courts in Dane County, Wisconsin
+general
+sign client | {client} | by
+sign designer | {contractor}
`;
