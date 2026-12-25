export default String.raw`
slug: nonprofit-bylaws
title: Nonprofit *bylaws*
name: Nonprofit bylaws
also: bylaws for a 501(c)(3), charity bylaws template, board bylaws, club bylaws, constitution and bylaws, PTA bylaws, booster club bylaws, homeowners club rules
use: The rules a nonprofit runs by: who's on the board, how they meet and vote, who signs, and where the money may go.
kind: record
area: business
when: You're setting up a charity, a club or a foundation, or the old bylaws no longer match what you do.
not: You haven't formed it yet. File the [nonprofit-articles] first. For a business, use the [corporate-bylaws].
sign: The board approves them by a vote. The secretary then signs the last page and keeps them with the minutes.
state: Every state | has a nonprofit law that fills any gap, and overrules a few things. Check the least number of directors: it's often three, and one in Delaware and California.
state: California | no more than 49 percent of a public charity's board can be people it pays, or their close family.
state: The IRS | asks for a copy with Form 1023, and looks at who controls the money.
law: What a 501(c)(3) must and mustn't do | IRS, exemption requirements | https://www.irs.gov/charities-non-profits/charitable-organizations/exemption-requirements-501c3-organizations
law: Paying insiders too much, and the tax on it | 26 U.S.C. § 4958 | https://www.law.cornell.edu/uscode/text/26/4958
law: California's 49 percent rule | Cal. Corp. Code § 5227 | https://california.public.law/codes/corporations_code_section_5227
law: Miss three yearly filings, and the exemption is gone | IRS, automatic revocation | https://www.irs.gov/charities-non-profits/automatic-revocation-of-exemption
q: Do we need members? | Most small charities are simpler without them. "Members" in the legal sense can vote and sue. Call supporters "friends" if they only give money and get a newsletter.
q: Can the founder be paid? | Yes, a fair wage for real work, set by people who don't benefit from it. Nobody owns a nonprofit, so there are no profits to share.
q: Can we change these later? | Yes, by the vote that the last section asks for. Tell the IRS about big changes on your next yearly return.
with: nonprofit-articles, conflict-of-interest-policy, board-member-agreement, whistleblower-policy
---
@ The organization
name: Its full name | Riverside Community Garden Association
state_in: State where it's formed | Oregon
at: Its main office | 340 Mill Street, Eugene, OR 97401
mission: What it's for | grow fresh food on empty lots, and teach children and adults how to do the same | long
charity? Is it, or will it be, a 501(c)(3) charity? | *yes: Yes | no: No, it's a club or another kind
@ Members
members? Does it have members who vote? | *no: No, the board decides | yes: Yes
join: Who can be a member | anyone who lives in Lane County, supports the mission and pays the yearly dues | long
quorum_m: Members needed for a vote, in percent | 20 | number
@ The board
least: Fewest directors | 5 | number
most: Most directors | 11 | number
term: Years in a term | 3 | number
terms: Terms in a row, at most | 2 | number
meet: How often the board meets | at least four times a year
@ Money
year: Last day of the budget year | December 31
two: Payments that need two signatures: over | 1000 | money
@ Starting
date: Day these are approved | 2027-01-14 | date
secretary: Secretary | Alma Reyes
---
# Bylaws of {name}
## The organization {#org}
a) **{name}** is a nonprofit corporation formed in {state_in}. Its main office is at {at}. The board can move it.
b) Its purpose is to {mission}.
[charity=yes] c) It works only for charitable, educational, religious or scientific purposes, as section 501(c)(3) of the Internal Revenue Code uses those words. It won't do anything that such an organization isn't allowed to do.
[charity=no] c) It isn't run for profit, and it doesn't pay out what it earns to the people who run it.
## Members {#members}
[members=no] a) It has no members. Whatever the law lets members decide, the board decides.
[members=no] b) The board may give supporters a title, such as "friend." The title doesn't carry a vote.
[members=yes] a) Membership is open to {join}. Nobody is turned away because of race, religion, sex, age, disability, sexual orientation or origin.
[members=yes] b) Members meet once a year. The secretary sends notice by email or mail 10 to 60 days before. The board, or a tenth of the members, can call another meeting.
[members=yes] c) Each member has one vote. A vote counts if at least {quorum_m} percent of the members take part, in person, online or by ballot, and more say yes than no.
[members=yes] d) Members elect and remove directors, approve any change to their own rights under section {#members}, and decide whether to merge or close.
[members=yes] e) A member may leave at any time. The board may end a membership for unpaid dues, or for serious harm to the organization after hearing the member first.
## The board {#board}
a) The board runs the organization. It has between {least} and {most} directors, all at least 18.
b) {members=no:The board elects}{members=yes:The members elect} directors for terms of {term} years. The first terms are staggered, so that about a third end each year. Nobody serves more than {terms} full terms in a row without a year off.
c) The board fills an empty seat until the term ends.
d) A director may leave by writing to the chair. {members=no:The board may remove a director by a vote of two-thirds of the others}{members=yes:The members may remove a director at any time}, and a director who misses three meetings in a row without a good reason has resigned, if the board says so.
e) Directors aren't paid for being directors. They can be paid back for real expenses.
f) Members of one family or household may never make up more than a third of the board.
> An odd number between five and eleven works for most. Fewer means nobody is there to say no; more means nobody decides.
## What a director owes {#duties}
a) **Care:** read the papers, come to the meetings, ask the questions.
b) **Loyalty:** put the organization first, and follow its conflict of interest policy.
c) **Obedience:** keep to the mission, these bylaws and the law.
## Meetings and votes {#meetings}
a) The board meets {meet}. The secretary sends the date, the agenda and the budget report at least five days before. In an emergency the chair can call a meeting on 24 hours' notice.
b) Directors may join by phone or video, if everyone can hear everyone else. They can't send someone else to vote.
c) More than half the directors in office have to be there. A decision needs more yes votes than no votes, unless these bylaws ask for more.
d) The board can also decide without a meeting if every director agrees in writing. An email counts.
e) The secretary writes minutes of every meeting: who came, what was decided, and who sat out.
> Minutes don't record who said what. They record what was decided, and that someone thought about it.
## Officers {#officers}
a) The board chooses a chair, a secretary and a treasurer each year, from its own members. One person can hold two offices, but not chair and treasurer.
b) The **chair** runs the meetings and speaks for the board. The **secretary** keeps the minutes, the records and these bylaws. The **treasurer** watches the money, and reports on it at every meeting.
c) The board may hire an executive director, who runs the daily work and hires the staff. The board sets the pay, after looking at what similar jobs pay, and writes down how it decided.
## Committees {#committees}
a) The board can set up committees. One that can act for the board has at least two directors and nobody else.
b) No committee can change these bylaws, choose directors, approve the budget, or sell most of what the organization owns.
## Money {#money}
a) The budget year ends on {year}. The board approves a budget before each one starts.
b) Payments over {two} need two people to approve them. Nobody approves a payment to themselves or their family.
c) Gifts for a special purpose are tracked and spent on that purpose.
d) No loans to directors or officers, ever.
e) The books are open to every director at any time. Someone outside looks over them every year.
[charity=yes] f) **Nobody profits.** No part of what the organization earns goes to a director, an officer or any other private person, except fair pay for real work and payments that further its purpose.
[charity=yes] g) It takes no part in any campaign for or against a candidate for public office. Lobbying is never more than a small part of what it does.
> The filing to remember: a Form 990, 990-EZ or the short 990-N, every year. Miss three in a row and the exemption ends by itself.
## Conflicts, reports and records {#policies}
The board adopts a conflict of interest policy, a policy that protects people who report wrongdoing, and a rule for how long records are kept. Every director signs a statement about conflicts once a year.
## Protecting the people who serve {#protect}
a) The organization pays the reasonable costs, judgments and settlements of a director, officer or volunteer who is sued for something they did for it in good faith, as far as the law allows.
b) It doesn't pay for bad faith, for breaking the law on purpose, or for a private gain that wasn't allowed.
c) The board buys insurance for this when it can afford it.
## Closing down {#closing}
a) Closing takes a vote of two-thirds of the directors in office{members=yes:, and of the members who vote}.
[charity=yes] b) After the debts are paid, everything left goes to one or more other 501(c)(3) organizations with a similar purpose, or to a government for a public purpose. Nothing goes to a director, officer or donor.
[charity=no] b) After the debts are paid, everything left goes where the articles and the law of {state_in} say.
## Changing these bylaws {#change}
The board may change these bylaws by a vote of two-thirds of the directors in office, if the exact words were sent out at least 10 days before. {members=yes:A change to the members' rights also needs the members' vote.}
### Secretary's statement
I'm the secretary of {name}. These are its bylaws, as the board approved them on {date}.
+sign secretary | {secretary}
`;
