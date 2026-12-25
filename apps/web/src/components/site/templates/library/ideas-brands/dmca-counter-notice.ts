export default String.raw`
slug: dmca-counter-notice
title: Get your post *put back*
name: DMCA counter-notice
also: DMCA counter notification, counter notice template, restore removed video, dispute copyright strike, YouTube counter notification letter, wrongful takedown response
use: Answers a wrong takedown. Unless the other side sues, the site has to put your post back within 10 to 14 business days.
kind: letter
area: intellectual-property
when: Your video, listing or page was removed for copyright, and it's yours, licensed, or fair use.
not: You're not sure that you had the right to use it. This is signed under penalty of perjury, and it can bring a lawsuit, so ask a lawyer first.
sign: The person who posted it.
state: Your name and address | go to the person who complained. If that's not safe, a lawyer can send it for you.
state: Platforms | often have a dispute form that comes before this. Try it first, because it's quicker and doesn't invite a lawsuit.
law: What a counter-notice has to say | 17 U.S.C. § 512(g)(3) | https://www.law.cornell.edu/uscode/text/17/512
law: Fair use, and the four things that courts look at | 17 U.S.C. § 107 | https://www.law.cornell.edu/uscode/text/17/107
law: The small claims board for copyright, which can hear these cases | Copyright Claims Board | https://ccb.gov/
q: What if they sue me? | Then it stays down while the case goes on. If you win, and the notice was knowingly false, they may have to pay your costs and your lawyer.
q: Does a counter-notice clear my strike? | On most platforms, yes, if it's put back. Check the platform's own rules.
with: dmca-takedown, copyright-license, copyright-cease-and-desist, notice-of-appearance
---
@ You
me: Your name, address, phone and email | Keisha Barlow\n1610 Magnolia Lane, Macon, GA 31201\n(555) 010-0138\nkeisha@barlowbakes.example | lines
signer: Who signs | Keisha Barlow
county: Your federal court district | the Middle District of Georgia | text | Search for your county and "federal district court"
date: Date | 2027-11-15 | date
@ Who gets it
to: The site's designated agent | Copyright Agent\nStreamhouse, Inc.\n1 Market Street, San Francisco, CA 94105\ncopyright@streamhouse.example | lines
ref: Their number for the complaint | SH-9920417
@ What was removed
what: What it was | a 12-minute video called "Three breads from one dough" | long
was: Where it was, before they removed it | streamhouse.example/watch/8KfR2x
gone: Day it was removed | 2027-11-09 | date
@ Why that was wrong
why? Which is it? | *mine: I made all of it | license: I had permission | fair: It's fair use | mix: They've confused it with something else
facts: The facts, in two or three sentences | I filmed it in my own kitchen on October 30, 2027. The music is a track that I bought from Loopfield, and the receipt is enclosed. | long
---
{me}
{date}
**By email**
{to}
**Counter-notice under 17 U.S.C. § 512(g)(3): your reference {ref}**
To the designated agent:
### 1. What was removed
You removed this on {gone}: {what}. Before that it was at {was}.
### 2. Why it should come back
[why=mine] I made it myself, all of it.
[why=license] I had the right to use everything in it.
[why=fair] It's fair use. I used only what I needed, to comment on it, teach from it or change it into something new, and nobody would buy mine instead of the original.
[why=mix] It isn't the work that the complaint describes.
{facts}
> Short and factual. The person who complained will read every word, and so may a judge.
### 3. My statements
**Under penalty of perjury,** I have a good faith belief that this material was removed or disabled because of a mistake or misidentification.
My name, address and telephone number are at the top of this letter.
I consent to the jurisdiction of the federal district court for the judicial district where my address is, which is {county}. I'll accept service of process from the person who sent the notice, or from their agent.
> You're agreeing that they can sue you in your own federal court. The law requires this sentence, so don't take it out.
### 4. What I'm asking
Please send this to the person who complained, and put my material back no sooner than 10 and no later than 14 business days after you get it, unless they tell you first that they've gone to court.
+sign me | {signer}
`;
