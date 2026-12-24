export default String.raw`
slug: closing-letter
title: Letter to *close* a file
name: Closing letter
also: file closing letter, end of representation letter, case closing letter, end of engagement letter, matter closed letter
use: Tells a client that the work is done, what's still theirs to watch, and what happens to the file.
kind: letter
area: business
when: You've finished what you were hired for.
not: You're leaving before the end. Send the [disengagement-letter].
sign: The lawyer in charge, within a month of finishing.
state: The clock | for a malpractice claim often starts, and conflict rules loosen, only when the work has clearly ended. This letter is the clear end.
law: Duties to someone who used to be your client | Minn. R. Prof. Conduct 1.9 | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/1.9/
law: How long one state makes you keep money records | Minn. R. Prof. Conduct 1.15 | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/1.15/
q: Why bother, if everyone knows it's over? | They often don't. A client who thinks that you're still their lawyer will blame you for a renewal date nobody was watching.
q: May I ask for a review? | In most states, yes, if you don't pay for it or write it yourself. Ask once, warmly, at the end.
with: disengagement-letter, file-retention-policy, engagement-letter-hourly
---
@ You and the client
firm: Firm, address and phone | Alder and Wren Law, PLLC\n415 Second Avenue North, Suite 310\nMinneapolis, MN 55401\n(555) 010-0114 | lines
lawyer: Your name | Miriam Alder
to: Client's name and address | Ingrid Halvorsen\nPrairie Clay Studio, LLC\n88 Harrison Street\nMinneapolis, MN 55401 | lines
dear: Name in the greeting | Ingrid
date: Date | 2027-05-10 | date
@ The end
matter: Matter | your lease at 88 Harrison Street
did: What got done | The lease was signed on April 22, and the landlord has paid for the ventilation work. | long
yours: What's theirs to watch from now on | December 31, 2031: last day to tell the landlord that you want to renew. Put it in your calendar today, twice.\nEvery January: send the landlord a new certificate of insurance.\nKeep the photographs of the space as it was on the day you moved in. | lines
@ The file and the money
sum: Being returned from trust | 212 | money
keep: Years you keep the file | 7 | number
orig: Originals you're sending back | your signed lease, and the landlord's letter about the roof | long
again: How you might help again | hiring your first employees, or protecting the studio's name | long
---
{firm}
{date}
{to}
**{^matter}: our work is done**
Dear {dear}:
Congratulations, and thank you for trusting us with this. {did} **That finishes what you hired us for, and we've closed the file. We're no longer acting as your lawyers in this.**
### What's yours to watch now
- {yours}
**We won't be reminding you of these**, or telling you if the law changes. If something comes up, call, and we'll be glad to talk about starting again.
> This list is the reason for the letter. Read the document once more and pull out every date.
### Your papers
Enclosed: {orig}. Keep them somewhere safe. We'll keep our copy of the file until {keep} years from today, and then destroy it without writing again. You can have a copy at any time before then.
### Money
Enclosed is our final bill, already paid from your advance, and a check for **{sum}**, which is everything left in our client trust account.
### Next time
If you ever need help with {again}, or know someone who does, we'd be happy to hear from you.
Warm regards,
+sign lawyer | {lawyer}
`;
