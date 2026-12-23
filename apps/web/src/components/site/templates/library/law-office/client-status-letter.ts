export default String.raw`
slug: client-status-letter
title: *Status* letter to a client
name: Client status letter
also: case update letter, client update email template, status report letter to client, progress letter attorney
use: Tells a client in one page what happened, what it means, what's next, and what you need from them.
kind: letter
area: business
when: Once a month in an active matter, after anything big, and after two quiet months.
not: There's an offer on the table. Use the [settlement-authority-letter].
sign: The lawyer in charge.
state: Every state | makes you keep clients reasonably informed. Silence is among the most common complaints to the bar.
law: Keep the client informed | Minn. R. Prof. Conduct 1.4 | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/1.4/
q: What if nothing has happened? | Say that. "Nothing has changed, and that's normal at this stage" takes one minute to send and saves three worried calls.
with: engagement-letter-hourly, retainer-replenishment-letter, settlement-authority-letter
---
@ You and the client
firm: Firm, address and phone | Holloway Ferris, PLLC\n12 Court Square\nMontpelier, VT 05602\n(555) 010-0143 | lines
lawyer: Your name | Joan Ferris
to: Client's name and address | Andrea Whitlock\n88 Elm Street\nMontpelier, VT 05602 | lines
dear: Name in the greeting | Andrea
date: Date | 2027-09-13 | date
@ The update
matter: Matter | your case against Ridgeline Builders
short: The one thing to know | The judge denied their motion to dismiss, so your case goes on. | long
did: What happened | On September 9 the judge ruled that your complaint says enough. The ruling is enclosed.\nTheir answer is due on September 23.\nWe sent them our first questions and document requests. | lines
means: What it means | This was their best chance to end the case early. It doesn't mean that you'll win, but it's a good sign, and it often starts talk of settling. | long
@ What's next
next: What's coming, with dates | October 6: a short call with the judge to set the schedule. You don't need to be there.\nOctober and November: we trade documents.\nJanuary: they'll probably want to question you under oath. We'll prepare together. | lines
need: What you need from the client | Your photos of the foundation, by September 24\nThe name of the second contractor you called | lines
cost: Money | You've been billed $6,120 so far. I expect about $3,500 more through November. | long
---
{firm}
{date}
{to}
**{^matter}: where things stand**
Dear {dear}:
**{short}**
> Put the news in the first line. A client reads a lawyer's letter with their heart pounding.
### What happened
- {did}
### What it means
{means}
### What's next
- {next}
### What I need from you
- {need}
### Money
{cost}
Please don't throw away or delete anything about this, and don't post about it. If you have a question, call. Asking is part of what you've hired me for.
Sincerely,
+sign lawyer | {lawyer}
`;
