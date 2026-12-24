export default String.raw`
slug: limited-scope-agreement
title: *Limited scope* agreement
name: Limited scope agreement
also: unbundled legal services agreement, limited representation agreement, discrete task agreement, legal coaching agreement
use: You help with one part of a matter and the client does the rest, with a clear line between the two.
kind: contract
area: business
when: A client can't afford full representation, or wants help with one thing: a review, a hearing, a draft.
not: The line can't be drawn safely, because the client can't handle the rest. Take the whole matter or none of it.
sign: You and the client, in writing, before you start.
state: Going to court for one thing | many states let you, with a form that tells the judge when you're in and when you're out.
state: Writing papers for someone who files them alone | some states want the paper to say that a lawyer helped.
state: Family law | several states have a required form.
law: You may limit the work, if it's reasonable and the client understands | Minn. R. Prof. Conduct 1.2(c) | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/1.2/
law: What competence takes, even for a small job | Minn. R. Prof. Conduct 1.1 | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/1.1/
q: Am I still responsible for the parts I don't do? | Not for doing them. But if you see a problem just outside the line, such as a deadline or a claim they've missed, tell the client in writing.
with: engagement-letter-hourly, flat-fee-agreement, notice-of-appearance, closing-letter
---
@ The firm and the client
firm: Firm | Lindqvist Law Office
lawyer: Lawyer in charge | Astrid Lindqvist
client: Client | Marcus Bell
date: Date | 2027-05-11 | date
@ The line
matter: What it's about | your divorce, Dane County case 27-FA-0881
we: What the lawyer does | Explain how property division works, in one meeting of up to 90 minutes\nRead your draft settlement and write down what worries us\nGo with you to the final hearing | lines
you: What the client does | Fill in and file every form\nKeep track of every deadline\nTalk with the other side, and with the court | lines
court? Does the lawyer go to court? | no: No | *yes: Yes, for one thing
hearing: What for | the final hearing on June 30, 2027
@ Money
fee: What it costs | $950 flat for the meeting and the review, and $290 an hour for the hearing
@ The end
end: It ends | when the final hearing is over, or on July 31, 2027, if that's sooner | long
---
# Limited scope agreement
**{client}** (the **"Client"**, or **"you"**) hires **{firm}** (the **"Firm"**, or **"we"**) on {date} to help with **part** of {matter}. {lawyer} will do the work. **You're handling the rest yourself.**
## Who does what {#line}
a) **We'll do this, and nothing else:**
- {we}
b) **You'll do this:**
- {you}
c) If something isn't on our list, it's yours. If you'd like us to do more, ask, and we'll write a new line here first.
> Write both lists. A list of what you do doesn't tell the client what's left, and that's where the harm happens.
## What that means {#risks}
a) Handling part of a case yourself has risks. You could miss a deadline, a claim or a defense that a lawyer with the whole case would have seen.
b) Our advice is only as good as what you tell us. We won't check your facts, or look into the rest of the matter.
c) If we notice something serious outside our part, we'll tell you. We don't promise that we'll notice.
d) You can hire a lawyer for the whole matter at any time. We've talked about whether you should.
## Court {#court}
[court=no] We won't go to court for you, or sign anything that's filed. If a paper that we helped write has to say so, you'll add that.
[court=yes] We'll appear in court only for {hearing}. We'll file a notice that says so, and another when we're done. Until then, and afterward, papers go to you.
## Money {#fees}
a) You'll pay {fee}. Anything you pay ahead stays in our client trust account until we've earned it.
b) You pay filing fees and other costs directly.
## The end {#end}
Our work ends {end}. After that we aren't your lawyers, and we won't be watching for deadlines or anything else. Either of us can end it sooner in writing, and we'll return what we haven't earned.
## Your yes {#yes}
You've read this, we've gone through it together, you understand what we aren't doing, and you agree to limit our work this way.
+sign client | {client}
+sign firm | {firm} | by
`;
