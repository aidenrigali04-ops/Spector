export default String.raw`
slug: artist-management
title: *Artist management* agreement
name: Artist management agreement
also: music manager contract, band manager agreement, talent management contract, personal manager agreement, actor manager contract, artist manager contract
use: Hires a manager to guide a musician's, actor's or creator's career for a share of what they earn.
kind: contract
area: business
when: Someone wants to manage you, or you're ready to manage someone, for a percentage.
not: You want one gig booked. Use the [live-performance-agreement].
not: They want to own your recordings or songs. That's a record or publishing deal, and it needs a lawyer.
sign: The artist and the manager. If the artist is under 18, a parent signs, and in some states a court has to approve it.
state: California | lets only a licensed talent agent get someone work, apart from recording deals. A manager who does it can lose the whole commission.
state: New York | has a similar rule, which allows booking that's a small part of managing.
law: California's license rule | Cal. Lab. Code § 1700.5 | https://california.public.law/codes/labor_code_section_1700.5
q: What percentage is normal? | Fifteen to twenty percent. Look harder at what it's a percentage of: gross income, or income after touring costs. The difference can be all of the profit.
q: What's a sunset clause? | It keeps paying the manager after the end on deals made while they worked for you, but less each year until it stops.
q: How long should the first one be? | A year or two, longer only if they reach a target. A manager who believes in it will accept a target.
with: band-agreement, live-performance-agreement, split-sheet, influencer-agreement
---
@ Who
artist: Artist, with any stage name | Delphine Okoro, who performs as Low Marsh
artist_address: Artist's address and email | 19 Bywater Lane, New Orleans, LA 70117, delphine@lowmarsh.example | long
manager: Manager | Terrence Hale
manager_address: Manager's address and email | 6 Frenchmen Street, New Orleans, LA 70116, terrence@halemgmt.example | long
@ The deal
field: What it covers | music: records, songs, touring, merchandise and sponsorships | long
where? Where | *world: Everywhere | us: The United States and Canada
start: Start date | 2027-02-01 | date
months: How many months | 18 | number
target: Target that extends it by a year | the Artist earns at least $60,000 in the first 18 months, before commission | long
@ The money
cut: Manager's share, in percent | 15 | number
out: What isn't counted | recording and video costs paid by a label, tour support, pay to the band and crew, and money from before this agreement | long
spend: Most the manager may spend without asking | 300 | money
@ Afterwards
one: Share in the first year after it ends, in percent | 10 | number
two: Share in the second year after it ends, in percent | 5 | number
---
# Artist management agreement
**{artist}** (the **"Artist"**), of {artist_address}, hires **{manager}** (the **"Manager"**), of {manager_address}, as their only manager for {field}, {where=world:everywhere in the world}{where=us:in the United States and Canada}.
## How long {#how-long}
This starts on {start} and lasts {months} months. It goes on for one more year if this target is met: {target}. After that it's extended only in writing.
> A target protects both sides. If the manager delivers, they get more time. If not, the artist is free without a fight.
## What the Manager does {#manager}
The Manager will:
- advise the Artist, honestly and often, on their work, image, team and money
- deal with labels, agents, promoters, publicists and lawyers, and pass on every serious offer within two days
- keep a plan for the next six months, and go over it with the Artist each month
- put the Artist's interests before their own, and say so if they stand to gain from a deal
**The Manager isn't a talent agent and doesn't promise to find work.** Where the law wants a license to get someone work, a licensed agent will do it.
> California takes this seriously. Managers there have lost years of commission over one booking.
## What the Artist does {#artist}
The Artist will show up, tell the Manager about offers and problems, and not hire another manager for the same work during this agreement. **The Artist has the last word on everything creative, on every deal, and on what they put their name to.**
## Commission {#commission}
a) The Manager gets {cut}% of what the Artist is paid for work covered by this agreement, on deals made while it lasts.
b) These don't count: {out}.
c) The Manager gets nothing on the Artist's other jobs, gifts, savings or family money.
## Who holds the money {#money}
a) **The Artist's income goes to an account in the Artist's name**, or to a business manager the Artist picks. The Manager is paid from it within 15 days, with a statement.
b) The Artist pays back reasonable costs the Manager can show receipts for. One over {spend} needs the Artist's yes first. The Manager's own office and phone aren't included.
c) Either side may look at the other's records about this agreement once a year.
> Never let one person make the deals, hold the money and write the statements.
## Signing for the Artist {#signing}
The Manager may sign for the Artist only for a single show, and only after the Artist has said yes in writing. Everything else the Artist signs.
## Ending it early {#ending}
a) Either side may end this if the other breaks an important promise, and doesn't put it right within 30 days of a written notice.
b) The Artist may end it with 30 days' notice if {manager} stops managing in person, is convicted of a crime of dishonesty, or takes the Artist's money.
## After it ends {#after}
On deals made during this agreement, the Manager gets {one}% of what's paid in the first year after it ends, {two}% in the second year, and nothing after that. There's no commission on new deals.
+general
+disputes Louisiana | the state courts in Orleans Parish, Louisiana
> The Artist should have their own lawyer read this, one the Manager didn't choose. Courts look at that when an artist asks to get out.
+sign artist | {artist}
+sign manager | {manager}
`;
