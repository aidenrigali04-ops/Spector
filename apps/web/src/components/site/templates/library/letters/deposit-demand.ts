export default String.raw`
slug: deposit-demand
title: Get your *security deposit* back
name: Security deposit demand letter
also: security deposit return letter, letter to landlord for deposit, demand letter for security deposit, landlord won't return deposit, itemized deductions letter, small claims deposit letter
use: Asks an old landlord for your deposit, with your state's deadline, its law and the penalty already written in.
kind: letter
area: real-estate
when: You've moved out, the deadline has passed, and the deposit hasn't come back, or it came back short.
not: You're the landlord, and you want to explain what you kept. Use the [security-deposit-statement].
sign: You, or everyone who was on the lease. Keep the mail receipt and a photo of the letter.
state: The deadline | runs from 14 days in New York to 60 days in a few states. Pick your state below, and the letter fills in the rest.
state: Normal wear | is the landlord's cost, in every state: faded paint, a worn carpet, small nail holes.
state: Your new address | has to reach the landlord in writing before the penalty applies in Texas, Ohio, Minnesota and some others.
law: New York | N.Y. Gen. Oblig. Law § 7-108 | https://newyork.public.law/laws/n.y._general_obligations_law_section_7-108
law: California | Cal. Civ. Code § 1950.5 | https://california.public.law/codes/civil_code_section_1950.5
law: Texas | Tex. Prop. Code § 92.109 | https://statutes.capitol.texas.gov/Docs/PR/htm/PR.92.htm#92.109
law: Florida | Fla. Stat. § 83.49 | https://m.flsenate.gov/Statutes/83.49
law: Washington | RCW 59.18.280 | https://app.leg.wa.gov/rcw/default.aspx?cite=59.18.280
law: Ohio | Ohio Rev. Code § 5321.16 | https://codes.ohio.gov/ohio-revised-code/section-5321.16
law: Minnesota | Minn. Stat. § 504B.178 | https://www.revisor.mn.gov/statutes/cite/504B.178
q: They sent a list of deductions. Is that the end of it? | No. They can only take the real cost of damage that you did, less the age of the thing. Ask for receipts, and say in writing what you disagree with.
q: They sold the building. Who owes me? | Usually the new owner, and in some states the old one too. Write to both.
q: My roommate paid half. Who gets the check? | A landlord can normally pay one of you for all. Say in the letter who gets the check, and both sign.
with: security-deposit-statement, small-claims-statement, repair-request, residential-lease
---
@ You
me: Your name and new address | Priya Raman\n44 Delancey Street, Apartment 5C\nNew York, NY 10002 | lines
signer: Who signs | Priya Raman
date: Date | 2027-09-20 | date
@ The landlord
to: Name and address | Corbel Property Management\n1180 Bedford Avenue\nBrooklyn, NY 11216 | lines
@ The home
home: Address you rented | 612 Halsey Street, Apartment 2, Brooklyn
out: Day you gave back the keys | 2027-08-31 | date
paid: Deposit you paid | 2650 | money
where? Which state is it in? | *ny: New York | ca: California | tx: Texas | fl: Florida | wa: Washington | oh: Ohio | mn: Minnesota | other: Another state
cite: Your state's deposit law | N.J. Stat. § 46:8-21.1 | text | Search for "security deposit law" and your state
days: Days it gives the landlord | 30 | number
penalty: What it costs a landlord who breaks it | twice what was wrongly kept, and my lawyer's fees | long
@ What came back
got? What have you had so far? | *none: Nothing at all | list: A list of deductions, and no money | part: Part of the money
back: How much came back | 900 | money
wrong: What you disagree with | "Repainting, $600": the paint was five years old and had faded. That's normal wear.\n"Cleaning, $250": I left it clean. The photos are dated August 31.\n"Broken blinds, $180": they were broken when I moved in. See the checklist. | lines
owed: What you're asking for now | 2650 | money
why: Why you should get it | I left the apartment clean and undamaged, and my rent was paid in full. | long
@ What happens next
by: Pay by | 2027-10-04 | date
proof: What you're enclosing | the lease, the move-in checklist, and photos taken on the last day | long
---
{me}
{date}
**By certified mail and email**
{to}
**Please return my security deposit: {owed}**
To whom it may concern:
I rented {home}, and gave back the keys on **{out}**. I had paid a deposit of **{paid}**.
[got=none] Nothing has come back, and I haven't had a list of deductions either.
[got=list] You sent a list of deductions, and no money.
[got=part] You sent back {back}, and kept the rest.
### What the law says
[where=ny] New York gives a landlord **14 days** after the tenant leaves to send an itemized list and whatever is left of the deposit. A landlord who misses that day loses the right to keep any of it. One who breaks the rule on purpose can owe up to twice the deposit on top. (N.Y. General Obligations Law § 7-108.)
[where=ca] California gives a landlord **21 days** after the tenant leaves to send an itemized list and whatever is left of the deposit. A landlord who keeps it in bad faith can owe up to twice the deposit on top. (Cal. Civil Code § 1950.5.)
[where=tx] Texas gives a landlord **30 days** after the tenant leaves and gives a new address in writing. A landlord who keeps the deposit in bad faith owes $100, three times what was wrongly kept, and the tenant's lawyer's fees. (Tex. Property Code §§ 92.103, 92.107 and 92.109.)
[where=fl] Florida gives a landlord **15 days** to return the deposit, or **30 days** to send written notice of what they mean to keep and why. A landlord who misses that notice has to return all of it. (Fla. Stat. § 83.49.)
[where=wa] Washington gives a landlord **30 days** after the tenant leaves to send a full statement, with the papers that support it, and whatever is left of the deposit. A landlord who misses that day owes all of it. If it was on purpose, a court can award up to twice the deposit. (RCW 59.18.280.)
[where=oh] Ohio gives a landlord **30 days** after the lease ends and the tenant leaves. A landlord who wrongly keeps any of it owes the same amount again, and the tenant's lawyer's fees. (Ohio Rev. Code § 5321.16.)
[where=mn] Minnesota gives a landlord **three weeks** after the lease ends and the tenant gives a new address. A landlord who misses that owes what was kept, and the same amount again as a penalty. (Minn. Stat. § 504B.178.)
[where=other] The law gives a landlord **{days} days** after the tenant leaves. One who breaks it can owe {penalty}. ({cite}.)
> Read your state's section once before you send this, because these rules change. The links are below the letter.
### Why it's owed
{why}
[got=list,part] I disagree with these deductions:
[got=list,part] - {wrong}
[got=list,part] Please send me the receipts for anything you still say I owe.
> For old things, a landlord can charge only what was left of their life. Ten-year paint that's five years old is worth half.
### What I'm asking
Please send **{owed}** to the address at the top of this letter by **{by}**.
If it hasn't come by then, I'll file a claim in small claims court. I'll ask for the deposit, everything that the law adds to it, and the filing fee.
I'd rather settle this now. If you think that I'm wrong, write and tell me why before that day.
> Judges see this case every week. The lease, the photos and this letter usually decide it.
Sincerely,
+sign me | {signer}
Enclosed: copies of {proof}
`;
