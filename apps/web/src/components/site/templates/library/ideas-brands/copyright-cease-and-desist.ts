export default String.raw`
slug: copyright-cease-and-desist
title: Tell someone to stop *copying* you
name: Copyright cease and desist letter
also: copyright infringement letter, stolen photo letter, stop using my image letter, demand letter copyright, plagiarism letter, unauthorized use letter, retroactive license letter
use: Tells someone who copied your work to stop, say how they used it, and pay a fair price for what they've had.
kind: letter
area: intellectual-property
when: A business used your photo, text, design or code without asking, and you want payment as well as removal.
not: You only want it gone from a website. The [dmca-takedown] is quicker.
sign: You, or your lawyer. Save dated screenshots before you send it, because the copy may vanish the same day.
state: If you registered in time | before the copying began, or within three months of first publishing, you can ask for $750 to $30,000 for each work, or up to $150,000 if it was on purpose, and your lawyer's fees.
state: If you didn't | you can still sue once it's registered, but only for what you lost and what they earned.
state: Smaller cases | up to $30,000 can go to the Copyright Claims Board, online and without a lawyer. The other side can opt out.
law: What a court can award | 17 U.S.C. § 504 | https://www.law.cornell.edu/uscode/text/17/504
law: Registering before you sue | 17 U.S.C. § 411 | https://www.law.cornell.edu/uscode/text/17/411
law: Why the date of registration matters | 17 U.S.C. § 412 | https://www.copyright.gov/title17/92chap4.html
law: The small claims board for copyright | Copyright Claims Board | https://ccb.gov/
q: How much should I ask for? | Start with what a license for that use would have cost, and say so. Many people ask for two or three times that, for having to chase it. A wild number gets ignored.
q: They say that they found it on Google. Does that excuse them? | No. Not knowing can lower what they owe, but it doesn't make it free.
q: I've waited two years. Is it too late? | You have three years from when you found out, or should have. Don't wait longer.
with: dmca-takedown, copyright-license, settlement-agreement, trademark-cease-and-desist
---
@ You
me: Your name and address | Mateo Rinaldi\n305 Birch Street\nTacoma, WA 98403 | lines
signer: Who signs | Mateo Rinaldi
date: Date | 2027-09-20 | date
@ Who it goes to
to: Name and address | Harbor Realty Group, Inc.\nAttention: General Counsel or Owner\n2 Pier Way\nTacoma, WA 98402 | lines
@ Your work
work: What it is | "Night Bus, Sixth Avenue," a photograph that I made in 2025 | long
shown: Where the real one can be seen | rinaldiphoto.example/night-bus
reg? Is it registered with the Copyright Office? | *yes: Yes | no: No, or not yet
number: Registration number, and its date | VA 2-460-771, June 2, 2025
@ What they did
used: How and where they used it | on the home page of harborrealty.example, and on a printed flyer for an open house | long
found: Day you found it | 2027-09-08 | date
@ What you want
price: What you'd have charged for this use | 1400 | money
ask: What you'll accept to settle it now | 2800 | money
keep? May they go on using it if they pay? | *no: No, take it down | yes: Yes, for one year
by: Answer and pay by | 2027-10-08 | date
---
{me}
{date}
**By certified mail and email**
{to}
**You're using my work without permission**
To whom it may concern:
I own the copyright in {work}. You can see the original at {shown}. {reg=yes:It's registered with the U.S. Copyright Office: {number}.}{reg=no:My copyright began the moment I made it, whether or not it's registered.}
On {found}, I found that you've been using it {used}. I never gave you permission, and I can't find any record of a license. If you have one, please send it to me.
> Attach screenshots that show the web address and the date. Without them, this is only your word.
### Why this matters
Only I may copy, show or publish my work, or allow someone else to (17 U.S.C. § 106). {reg=yes:Because it's registered, a court could award up to $30,000 for each work, or up to $150,000 if the copying was on purpose, and my lawyer's fees (17 U.S.C. §§ 504 and 505).}{reg=no:A court could order you to pay what I lost, and what you earned from it (17 U.S.C. § 504).}
[reg=yes] > These figures are right only if you registered before the copying started, or within three months of first publishing the work. If not, take that sentence out.
### What I'm asking
Please do these things by **{by}**:
[keep=no] a) Stop using it, everywhere, and delete your copies.
[keep=yes] a) Leave it up only if you pay. In return I'll allow the same uses for one year from today, with my name beside it.
b) Tell me in writing every place where you've used it, since when, how many copies were printed, and where you got it.
c) Pay me **{ask}**. For this use I'd have charged {price}. The rest is for using it first and not asking.
If you do all three, I'll consider this closed, and I'll sign a short release that says so.
### If we can't settle it
I'll file a claim with the Copyright Claims Board or in federal court. Until this is settled, please keep every email, invoice and file about it, and don't delete anything except the public copies.
You may not have known. A designer or a web agency may have told you that it was free to use. If so, please send this to them today, but the use is still yours to put right.
> Leave a door open like that. Most companies pay a fair number when they can do it without admitting bad faith.
Sincerely,
+sign me | {signer}
Enclosed: screenshots, and a copy of the original
`;
