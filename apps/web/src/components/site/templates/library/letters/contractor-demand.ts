export default String.raw`
slug: contractor-demand
title: Hold a *contractor* to the job
name: Demand letter to a contractor
also: letter to contractor for unfinished work, contractor demand letter, bad workmanship letter, notice of defects to contractor, contractor abandoned job letter, notice to cure construction
use: Lists what a contractor left undone or did badly, and gives them one fair chance to fix it or pay you back.
kind: letter
area: real-estate
when: They took the money and stopped coming, or the work is wrong and they won't put it right.
not: You haven't hired them yet. Use the [home-improvement-contract]. For a small repair in a rented home, write to the landlord with the [repair-request].
sign: The owner, or both owners. Send it to the address on the license as well as the one on the truck.
state: Florida | for a building defect, written notice comes at least 60 days before a lawsuit, and the contractor may inspect and make an offer. Many states have a rule like it.
state: California | a contractor can't take more than $1,000 or 10 percent as a down payment on a home job, whichever is less.
state: Every state's license board | takes complaints for free, and some run a fund that pays owners back. Look the license up before you write.
law: Florida: notice before a lawsuit | Fla. Stat. § 558.004 | https://m.flsenate.gov/Statutes/558.004
law: California: home jobs and down payments | Cal. Bus. & Prof. Code § 7159 | https://california.public.law/codes/business_and_professions_code_section_7159
law: Your state's consumer office | USA.gov | https://www.usa.gov/state-consumer
q: Can I hire someone else and send them the bill? | Usually, after you've given them a fair chance to fix it. That's what this letter does. Get two written estimates and take photos first.
q: They say that they'll put a lien on my house. Can they? | Only for work really done and not paid for, and there are strict steps. If a lien notice comes, don't ignore it: see a lawyer that week.
q: They weren't licensed. Does that help me? | A lot. In several states an unlicensed contractor can't collect, and may have to give back what you paid.
with: home-improvement-contract, small-claims-statement, notice-of-breach, mutual-release
---
@ You
me: Your name and address | Walter and June Abara\n52 Heron Road\nGainesville, FL 32605 | lines
signer: Who signs | Walter Abara
date: Date | 2027-06-28 | date
@ The contractor
to: Name and address | Sunline Kitchens, LLC\nAttention: Curtis Hale\n900 Depot Avenue\nGainesville, FL 32601 | lines
license: License number, if you know it | CGC 1528840
@ The job
what: What you agreed | replace our kitchen cabinets, counters and floor
signed: Date of the contract | 2027-02-08 | date
price: Full price | 24500 | money
paid: What you've paid | 18000 | money
due: When it was meant to be done | 2027-04-30 | date
@ What's wrong
why? What's the trouble? | *left: They stopped before the end | bad: The work is bad | both: Both
left: What isn't done | Four upper cabinets were never delivered.\nThe floor stops at the pantry door. | lines
bad: What's done badly | The counter slopes half an inch over six feet.\nTwo cabinet doors scrape and won't close. | lines
last: The last day anyone came | 2027-05-19 | date
quote: What someone else would charge to put it right | 7200 | money
who: Who gave you that price | Oak Hammock Builders, in a written estimate of June 21, 2027
@ What you want
want? What do you want? | *fix: Finish it and fix it | money: My money back
by: By when | 2027-08-30 | date
visit: When they can come to look | any weekday after 4 p.m., or on a Saturday morning | long
---
{me}
{date}
**By certified mail and email**
{to}
**Our contract to {what}: please {want=fix:finish the job}{want=money:return our money}** // Contract of {signed} // License {license}
To whom it may concern:
You agreed to {what} for {price}, and to be done by {due}. We've paid you **{paid}**. The last time anyone came was {last}.
[why=left,both] ### What isn't done
[why=left,both] 1) {left}
[why=bad,both] ### What's done badly
[why=bad,both] 1) {bad}
> Walk through with your phone and photograph each item on the list. Write the date on a piece of paper, and put it in the picture.
### What we're asking
[want=fix] Please finish the work and put these things right by **{by}**. Write to us within 10 days with a start date, and with who will come.
[want=money] You've had the time to finish, and we no longer want you to. Please pay us **{quote}** by **{by}**. That's what it will cost to have someone else do it.
You're welcome to come and look first. {^visit} would suit us. Please don't come at other times without asking.
### If that doesn't happen
We'll hire someone else and hold you to the difference. We already have a price: {quote}, from {who}. We'll also file a complaint with the state license board, make a claim on your bond, and go to court if we have to.
This letter is our written notice of these defects, for any law that asks for one. We're not paying anything more until this is settled.
> Before you withhold a payment, check what the contract says about stages. Holding back too much can put you in the wrong.
Sincerely,
+sign me | {signer}
Enclosed: the contract, proof of payment, photos and the estimate
`;
