export default String.raw`
slug: llc-operating-agreement
title: LLC *operating* agreement
name: LLC operating agreement
also: operating agreement, limited liability company agreement, single-member LLC, multi-member LLC, company agreement, articles of organization, LLC formation document, LLC agreement
use: The rulebook for a limited liability company, for one owner or several: money, votes, transfers and endings.
kind: contract
area: business
when: You've formed an LLC, or are about to, and want your own rules and not the state's default ones.
when: A bank, a landlord or an investor has asked for your operating agreement.
not: You plan to raise venture capital soon. Investors usually want a corporation; see the [certificate-of-incorporation].
sign: Every member signs, and the manager too if there is one. No witness or notary, and nothing to file.
state: New York | wants an operating agreement in writing, and a notice of the LLC's formation published in two newspapers within 120 days.
state: California | charges every LLC doing business there at least $800 a year.
state: Delaware | lets members agree to almost anything, but not to drop the duty to deal with each other honestly and fairly.
law: An operating agreement can change most default rules | 6 Del. C. § 18-1101 | https://delcode.delaware.gov/title6/c018/sc11/index.html
law: How LLCs are taxed unless they choose otherwise | 26 C.F.R. § 301.7701-3 | https://www.law.cornell.edu/cfr/text/26/301.7701-3
law: Who speaks for the LLC in a tax audit | 26 U.S.C. § 6223 | https://www.law.cornell.edu/uscode/text/26/6223
q: I own the LLC alone. Do I need this? | Yes. It's the best evidence that the company is separate from you, which is the reason to have an LLC. Banks ask for it too.
q: Do we have to split profits by ownership? | No. The table in the agreement can say anything you agree on. If the split of profits differs from what each person put in, have a tax adviser read it, because the IRS looks at whether it reflects real money.
q: What happens if we don't have one? | Your state's default rules apply. In many states that means equal votes, or equal shares of profit, whatever each person put in.
q: Is this what I file with the state? | No. You form the company with a short form called articles of organization, on your state's website. This is the agreement between the owners. You keep it, and don't file it.
with: buy-sell-agreement, mutual-nda, partnership-agreement
---
@ The company
company: LLC's full name | Juniper & Vale Ceramics, LLC
state: State it's formed in | Oregon
formed: Date formed | 2027-01-20 | date
purpose: What it does | make and sell handmade tableware and teach pottery classes | long | Finish the sentence: "The Company's purpose is to…"
office: Main office | 318 Alder Street, Hood River, OR 97031
@ The members
members? Who owns it | one: One person | *more: Two people or more
m1: First member | Rosa Delgado
m1_puts: What the first member puts in | $20,000 in cash
m1_share: First member's percentage | 60 | number
m2: Second member | Tom Vale
m2_puts: What the second member puts in | A kiln, two wheels and tools worth $13,000
m2_share: Second member's percentage | 40 | number
@ How it's run
run? Who runs it | *members: The members, together | manager: One manager
manager: Manager | Rosa Delgado
limit: Spending that needs a vote, from | 5000 | money
taxed? How it's taxed | *default: The usual way (its profits go on the members' own returns) | scorp: As an S corporation
---
# Operating agreement of // {company}
[members=more] This agreement is made by {m1} and {m2}, who are all the members of {company}, a {state} limited liability company formed on {formed} (the **"Company"**).
[members=one] This agreement is made by {m1}, the only member of {company}, a {state} limited liability company formed on {formed} (the **"Company"**).
## The company {#company}
a) The Company's purpose is to {purpose}, and any other lawful business.
b) Its main office is {office}. It keeps a registered agent in {state}.
c) It goes on until it's closed under {#closing}.
d) The Company owns its property. No member owns any particular thing the Company owns.
## Members and what they put in {#members}
[members=more] a) Each member puts in what the table says, and owns the percentage beside it:
[members=one] a) The member puts in what the table says and owns all of the Company:
|| Member | Puts in | Owns
[members=more] | {m1} | {m1_puts} | {m1_share}%
[members=more] | {m2} | {m2_puts} | {m2_share}%
[members=one] | {m1} | {m1_puts} | 100%
b) No member has to put in more. A member who lends the Company money does it with a written note, and is repaid as a lender.
c) No one is paid interest on what they put in, and no one can take it back except as this agreement allows.
> List things as well as cash, with the value you agree on. That number decides taxes and what each person gets back later.
## No personal liability {#liability}
A member or manager isn't personally responsible for the Company's debts just because of that role.
> This protection can be lost. Keep the Company's money in its own account, sign in its name, and don't pay personal bills from it.
## Profits and payouts {#profits}
[members=more] a) Profits and losses are shared by percentage, unless tax law requires otherwise.
[members=more] b) The members decide when to pay out cash, and how much. Payouts go to all members at the same time, by percentage.
[members=more] c) If there's enough cash, the Company will pay each member by April 1 at least enough to cover the income tax on their share of last year's profit.
[members=one] a) All profits and losses are the member's, who may take money out at any time the Company can afford it.
d) The Company won't pay out money it needs for its debts, or that the law doesn't let it pay.
> {members=more:Point (c) matters. Members owe tax on their share of the profit whether or not it was paid to them.}{members=one:Leave enough in the account to pay what the Company owes. A creditor can go after money taken out too soon.}
## Taxes {#taxes}
a) {taxed=default:The Company will be taxed in the usual way for an LLC: {members=one:it's ignored for income tax, and its profits go on the member's own return}{members=more:as a partnership, with each member reporting a share}.}{taxed=scorp:The Company will choose to be taxed as an S corporation. All payouts will then follow ownership exactly, and no one may become a member who isn't allowed to own shares in one.}
[members=more] b) {m1} speaks for the Company with the IRS in any audit, and will keep the other members told.
c) The Company keeps full books, and gives each member what they need for their tax return by March 15.
## How decisions are made {#decisions}
[run=members] a) {members=more:The members run the Company together. Everyday matters are decided by members who own more than half of it. Any member may sign for the Company on everyday matters.}{members=one:The member runs the Company, makes every decision and signs for it.}
[run=manager] a) {manager} is the manager, runs the Company day to day and signs for it. {members=more:Members who own more than half of the Company can replace the manager at any time.}{members=one:The member can replace the manager at any time.}
[members=more] b) These need a yes in writing from members who own at least two thirds: spending {limit} or more on one thing; borrowing; signing a lease; hiring a relative of a member; bringing in a new member; and suing or settling.
[members=more] c) These need everyone's yes in writing: selling the Company or most of what it owns; closing it; changing anyone's percentage; and changing this agreement.
[members=one] b) The member will keep a written note of any large decision, such as borrowing, buying property or closing the Company.
> {members=more:Look at what "two thirds" means with your own numbers. If one member owns 70%, the other has no say in it.}{members=one:A one-line note, dated and signed, is enough. It shows the Company acts for itself.}
[members=more] ## Time, and outside work {#work}
a) Members aren't paid for their work unless the members agree in writing on a fixed amount.
b) Each member will act honestly toward the Company and the others, and will tell them about any personal interest in a deal the Company is considering.
c) A member may have other work, but not a business that competes with the Company, unless the others agree in writing.
[members=more] ## Selling or passing on a share {#transfer}
a) A member may not sell, give away or pledge any part of their share without the others' written consent.
b) A member with a real offer must first show it to the others. They have 30 days to buy on the same terms, in proportion to what they own.
c) Someone who receives a share without that consent, for instance through a divorce or an inheritance, gets only its payouts. They don't get a vote or become a member until the others agree.
[members=more] ## If a member leaves or dies {#leaving}
a) A member may leave with 90 days' written notice. If a member leaves, dies, goes bankrupt or can't work for six months, the Company, and then the other members, may buy that share within 120 days.
b) The price is the share's fair value on that day. If the two sides can't agree on it within 30 days, an independent appraiser they both accept decides, and they split the cost.
c) The buyer may pay a quarter at closing and the rest in equal monthly payments over three years, with interest at the lowest rate the IRS accepts.
> If you skip one conversation, don't let it be this one. Life insurance on each member is the usual way to pay for it.
[members=one] ## If the member dies {#succession}
If the member dies or can't act, the person in charge of the member's estate or affairs may run the Company, sign for it, and choose a new member, so that it doesn't close for lack of one.
## Protecting the people who run it {#indemnify}
The Company will cover a member or manager for losses and reasonable expenses from anything they did for it honestly and in the belief that it was good for the Company. It won't cover fraud, knowing wrongdoing or a breach of this agreement.
## Closing the Company {#closing}
a) The Company closes when {members=more:all the members agree in writing}{members=one:the member decides so in writing}, or when a court orders it.
b) Someone the members choose will then finish its business, sell what it owns, and pay in this order: its debts, including any owed to members; what members put in and haven't had back; and the rest {members=more:by percentage}{members=one:to the member}.
c) They'll file what {state} asks for, close its tax accounts, and keep its records for seven years.
+law Oregon | the state courts in Hood River County, Oregon
[members=more] +general
[members=one] ## Changes {#amend}
[members=one] The member may change this agreement at any time, in a signed writing. If a court won't enforce part of it, the rest stays in force.
[members=more] +sign first_member | {m1}
[members=more] +sign second_member | {m2}
[members=one] +sign first_member | {m1}, sole member
[run=manager] +sign manager | {manager}, manager
`;
