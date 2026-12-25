export default String.raw`
slug: co-counsel-agreement
title: *Co-counsel* agreement
name: Co-counsel and fee sharing agreement
also: co counsel agreement, referral fee agreement attorney, fee split agreement lawyers, joint venture lawyers, local counsel agreement
use: Two firms take on one client together, and settle who does what, who pays the costs and how the fee is shared.
kind: contract
area: business
when: You're bringing in a trial lawyer, a specialist or local counsel, or referring a case and staying in it.
not: The other lawyer will work under you by the hour. Use the [contract-lawyer-agreement].
sign: Both firms, and the client, who has to agree to the split in writing.
state: Most states | allow a split if each firm is paid for its share of the work, or both take responsibility for the case.
state: California, Texas, Michigan and others | have rules of their own on referral fees. Some are looser and some want the client's signature on exact numbers.
law: When two firms may share a fee | Minn. R. Prof. Conduct 1.5(e) | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/1.5/
law: Responsibility for each other's work | Minn. R. Prof. Conduct 5.1 | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/5.1/
q: What does "joint responsibility" mean? | That if the other firm makes a mistake, the client can come to you. Check their malpractice insurance before you sign.
q: Can I take a referral fee and do nothing? | In many states only if you share the responsibility, and in some not at all.
with: contingency-fee-agreement, contract-lawyer-agreement, of-counsel-agreement, notice-of-appearance
---
@ The firms
one: First firm | Holloway Ferris, PLLC
two: Second firm | Mercado Injury Law, PC
date: Date | 2027-07-14 | date
@ The case
client: Client | Denise Holloway
matter: Case | her claim over the crash on March 14, 2027 | long
@ Who does what
job1: What the first firm does | Keeps the client informed, once every two weeks\nCollects the medical records\nDeals with liens | lines
job2: What the second firm does | Signs and files everything in court\nTakes and defends depositions\nTries the case | lines
lead? Who has the last word on strategy | one: The first firm | *two: The second firm
@ The money
split1: First firm's share of the fee, in percent | 35 | number
split2: Second firm's share of the fee, in percent | 65 | number
costs1: First firm's share of the costs, in percent | 35 | number
costs2: Second firm's share of the costs, in percent | 65 | number
cap: Both must agree to a cost over | 2500 | money
trust: Whose trust account the money goes through | the second firm's
cover: Malpractice insurance each firm keeps | 1000000 | money
---
# Co-counsel agreement
**{one}** (the **"First Firm"**) and **{two}** (the **"Second Firm"**) will represent **{client}** (the **"Client"**) together in {matter}. They agree to this on {date}.
## The Client comes first {#client}
a) The Client hired both firms, and knows about this agreement and the split. The Client's written yes is below.
b) The Client's fee agreement stays as it is. **The two firms together never charge more than it says.**
c) Each firm has checked for conflicts, and tells the other at once if one turns up.
## Who does what {#work}
a) The First Firm:
- {job1}
b) The Second Firm:
- {job2}
c) {lead=one:The First Firm}{lead=two:The Second Firm} has the last word on strategy. Settling is up to the Client.
d) Both firms get every filing, order and offer the day it arrives. The Second Firm keeps the calendar, and the First Firm checks it.
> Two calendars, one owner. The deadline that everybody thought the other firm had is how co-counsel end up as co-defendants.
## Responsibility {#duty}
a) **Both firms are responsible to the Client for the whole case.**
b) Between themselves, each firm pays for its own mistakes.
c) Each keeps at least {cover} in malpractice insurance until two years after the case ends, and shows proof when asked.
## Costs {#costs}
a) The First Firm advances {costs1} percent of the costs, and the Second Firm {costs2} percent, each month.
b) Both must agree to any single cost over {cap}.
c) If there's no recovery, each firm bears what it advanced, unless the Client's agreement says that the Client pays.
## The fee {#fee}
a) Of any fee, the First Firm gets **{split1} percent** and the Second Firm **{split2} percent**.
b) The money goes through {trust} client trust account. Costs are paid back first, then the fee is divided, on the day the Client is paid.
c) If either firm does much more or much less than planned, they'll talk about a fair change. A new split needs the Client's written yes.
> The total has to be reasonable, and so does each share. Keep time records, even in a contingency case. You'll want them if a court asks.
## If it ends early {#end}
a) Either firm can leave if the rules and the court allow it, with 30 days' notice. The Client can let either firm go at any time.
b) A firm that leaves is paid for the value of what it did, out of the fee when there is one, and no more than its share above. A firm that leaves for no good reason, or that's let go for cause, gets no more than a court would give it.
## Between the firms {#between}
a) What the firms tell each other about the case is as confidential as what the Client tells them.
b) They aren't partners in anything but this case, and neither can sign for the other.
+disputes Colorado | the state courts in Denver, Colorado
+sign first_firm | {one} | by
+sign second_firm | {two} | by
### The Client's consent
I've read this. I agree that both firms represent me, that they share the fee as it says, and I know that the total I pay doesn't change because of it.
+sign client | {client}
`;
