export default String.raw`
slug: podcast-co-host-agreement
title: *Podcast co-host* agreement
name: Podcast co-host agreement
also: podcast partnership agreement, co-hosting contract, podcast ownership agreement, YouTube channel partnership agreement
use: Two or more hosts settle who owns the show, how money is split, and who keeps the feed if someone leaves.
kind: contract
area: business
when: You're starting a show, channel or newsletter with a friend. Do it before the first sponsor.
not: One of you owns the show and pays the other to appear. Use the [independent-contractor-agreement].
sign: Every host signs.
law: People who make a work together own it together, unless they agree otherwise | 17 U.S.C. § 201 | https://www.law.cornell.edu/uscode/text/17/201
law: Running a business together can make you partners without any paper | IRS, Partnerships | https://www.irs.gov/businesses/small-businesses-self-employed/partnerships
q: What usually breaks a show up? | One person ends up doing the editing, booking and email while the other only talks. Write down who does what, and change the split when that changes.
q: Should we form a company? | Once there's steady money, or anything that could get you sued, yes. Until then this agreement does the most important work.
with: podcast-guest-release, partnership-agreement, llc-operating-agreement
---
@ The hosts
one: First host | Bea Castellanos
two: Second host | Wendell Pruitt
date: Date | 2027-01-20 | date
show: Name of the show | The Second Shift
about: What it's about | what people do for work between midnight and six | long
@ The work
job1: What the first host does | booking guests, sound editing and the monthly accounts | long
job2: What the second host does | research, scripts, social media and sponsors | long
often: How often it comes out | every second Tuesday
@ The money
share1: First host's share, in percent | 50 | number
share2: Second host's share, in percent | 50 | number
limit: Spending that needs both hosts' yes | 200 | money
@ If someone leaves
keep? Who keeps the show | *stay: Whoever stays | end: Nobody, the show ends
buy: Months of the leaver's share, after they leave | 6 | number
---
# Podcast co-host agreement
This agreement is made on {date} between **{one}** and **{two}** (the **"Hosts"**), who are making **{show}** (the **"Show"**), a podcast about {about}.
## Who does what {#work}
|| Host | Job
| {one} | {job1}
| {two} | {job2}
A new episode comes out {often}. If a Host can't do their part for a while, they'll say so early and the other can bring in help, paid from the Show's money.
> Look at this table again every three months. It's where resentment starts.
## Who owns the Show {#ownership}
a) The Hosts own the Show together in the shares in {#money}: the name, the artwork, the episodes, the feed, the website, the accounts and the list of subscribers.
b) The feed, the web address and every account are kept under an email address both Hosts can open. Neither will change a password without telling the other the same day.
> Decide this first. Whoever controls the feed controls the show, whatever a contract says.
## Money {#money}
a) Income from ads, sponsors, subscriptions, events and goods goes into one account that both Hosts can see.
b) It first pays the Show's costs. What's left is split each month: {share1} percent to {one} and {share2} percent to {two}.
c) Spending more than {limit} on one thing takes a yes from both.
d) Each Host pays their own taxes.
## Decisions {#decisions}
a) Both must agree to change the name, take on a sponsor, sign a contract, add a host, or sell the Show.
b) Either may refuse a sponsor or a guest they couldn't stand behind.
c) If they can't agree after a week, they'll ask someone they both trust, and take the advice unless both would rather not.
## Other projects {#others}
Each Host may appear anywhere and make other shows, but not another one about {about} without asking.
## If someone leaves {#leaving}
a) A Host who wants to leave gives 60 days' notice, records what's already planned, and helps hand things over.
[keep=stay] b) The one who stays keeps the Show, its name and its feed. The one who leaves gets their share of the profit for {buy} months more, and stays credited on the episodes they made.
[keep=stay] c) Old episodes stay up. The one who stays can't use them to make a computer copy of the other's voice.
[keep=end] b) The Show ends. Neither uses its name again without the other. Old episodes stay up, and what they earn is split as before.
d) If a Host dies or can't work any longer, their family gets their share for {buy} months.
+law Illinois | the state courts in Cook County, Illinois
+general
+sign first_host | {one}
+sign second_host | {two}
`;
