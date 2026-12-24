export default String.raw`
slug: joint-venture-agreement
title: *Joint venture* agreement
name: Joint venture agreement
also: JV agreement, contractual joint venture, teaming agreement, collaboration agreement, strategic alliance agreement
use: Two businesses take on one project together, share the cost and split what it makes.
kind: contract
area: business
when: Two companies will do one thing together, such as an event, a building or a product, and stay separate otherwise.
not: You're merging your businesses or starting a lasting one. Form a company and use the [llc-operating-agreement].
not: No money is involved. Use the [memorandum-of-understanding].
sign: Someone with authority signs for each side.
state: Most states | treat a joint venture like a partnership for that one project, which means each side can be made to pay the project's debts.
law: Joint ventures are usually taxed as partnerships | 26 U.S.C. § 761 | https://www.law.cornell.edu/uscode/text/26/761
q: Should we form a separate company for it? | If the project borrows money, hires people or could hurt someone, yes. A contract like this one is fine for something short with modest risk.
q: Who owns what we make together? | Decide before you start. Joint ownership sounds fair but is hard to live with, since either owner may be able to use it without the other.
with: llc-operating-agreement, memorandum-of-understanding, mutual-nda
---
@ The two sides
a: First company | Ironwood Timber Frames, LLC
b: Second company | Meadowlark Event Barns, Inc.
date: Start date | 2027-03-15 | date
@ The project
project: The project | build one timber event barn on Meadowlark's land near Galena, Illinois, and rent it out for its first three seasons | long | Finish the sentence: "The two companies will…"
a_does: What the first company does | Design and raise the timber frame\nKeep the building in good repair for three seasons | lines
b_does: What the second company does | Provide the land, permits and utilities\nMarket the barn, take bookings and run the events | lines
a_puts: Money the first company puts in | 60000 | money
b_puts: Money the second company puts in | 90000 | money
a_share: First company's share of profits, as a percentage | 40 | number
b_share: Second company's share of profits, as a percentage | 60 | number
@ Running it
a_rep: First company's decision-maker | Hollis Greer
b_rep: Second company's decision-maker | Anita Kowalski
end: End date | 2030-10-31 | date
owner? What's left at the end belongs to | *b: The second company, which pays the first for its part | shared: Both, in the same shares as the profits
---
# Joint venture agreement
This agreement starts on {date}. {a} (**"First Company"**) and {b} (**"Second Company"**) will {project} (the **"Project"**).
## What each side does {#roles}
a) The First Company will:
- {a_does}
b) The Second Company will:
- {b_does}
c) Neither will do anything else in the Project's name without the other's consent.
## Money in {#money-in}
|| Company | Puts in | Share of profits and losses
| {a} | {a_puts} | {a_share}%
| {b} | {b_puts} | {b_share}%
a) The money goes into a bank account used only for the Project. Payments over $5,000 need both companies' approval.
b) If the Project needs more, both must agree in writing before either has to add anything.
c) Neither is paid for its own staff or overhead unless the budget says so.
> Keep the project's money apart from day one. Mixed accounts are why joint ventures end up in front of accountants.
## Money out {#money-out}
a) Each quarter, the companies pay the Project's bills, keep what it will need for the next three months, and split the rest by the shares above.
b) Each may look at the Project's books at any time. The Second Company keeps them, and sends a statement within 30 days after each quarter.
c) If tax law treats the Project as a partnership, the companies will file its return and divide its profit or loss by the same shares.
## Decisions {#decisions}
a) {a_rep} speaks for the First Company and {b_rep} for the Second. Decisions about the Project need both.
b) Neither may borrow, sign a contract or hire someone for the Project without the other's written yes, except for purchases already in the budget.
c) If they can't agree within 10 days, the owners of the two companies will meet. If that fails, {#disputes} applies.
> The limit in (b) matters because each side can be held to the other's promises.
## What each side keeps {#ownership}
a) Each keeps what it owned before, and lends it to the Project only while the Project lasts.
b) What's made or bought for the Project belongs to both, in the same shares as the profits, until it ends.
c) When it ends, {owner=b:the Second Company keeps what's left and pays the First Company its share of the value, as an independent appraiser sets it, within 90 days}{owner=shared:both keep what's left in those shares, or sell it and split the money}.
## Insurance and responsibility {#insurance}
a) Each will carry liability insurance of at least $1,000,000 for each claim, name the other on it, and carry workers' compensation insurance for its own people.
b) Each pays for harm its own people cause. Otherwise the two share the Project's losses in the same shares as the profits.
+confidential
## Only this Project {#limits}
The two remain separate companies. Outside the Project, each can do what it likes, including competing with the other.
## Ending it {#ending}
a) This agreement ends on {end}, or when both agree, or when the Project is finished.
b) One company may end it if the other breaks it seriously and doesn't fix that within 30 days of written notice, or goes bankrupt.
c) They'll then finish or cancel what's in hand, pay the Project's bills, give each its money back as far as there's enough, and split what's left.
+disputes Illinois | the state courts in Jo Daviess County, Illinois
+general
+sign first_company | {a} | by
+sign second_company | {b} | by
`;
