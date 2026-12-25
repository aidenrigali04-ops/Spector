export default String.raw`
slug: joint-representation-consent
title: Consent to *share* a lawyer
name: Joint representation consent
also: joint representation agreement, dual representation consent, common representation letter, joint representation waiver, spouses joint representation
use: Two people ask one lawyer to represent both of them, and agree there'll be no secrets between them.
kind: contract
area: business
when: A couple wants wills, partners are starting a company, or two defendants have the same story.
not: They already disagree about something that matters. Each needs their own lawyer.
not: It's a divorce, or a criminal case. Don't.
sign: Each person you'll represent, and you. Talk with each of them alone first, even for ten minutes.
state: Couples | in some states a lawyer has to say in writing how secrets between them are handled.
state: Settling for both together | needs each one's consent in writing, after they know every claim and what each will get.
law: When one lawyer may represent two people | Minn. R. Prof. Conduct 1.7 | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/1.7/
law: Settling for several clients at once | Minn. R. Prof. Conduct 1.8(g) | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/1.8/
q: What if one of them tells me a secret? | You can't keep it from the other if it matters to the work. Say that before anyone tells you anything.
q: Why does it cost less, and what's the catch? | One lawyer, one bill. The catch is that if they fall out, that lawyer usually has to leave both.
with: conflict-waiver, engagement-letter-hourly, last-will, founders-agreement
---
@ The firm
firm: Firm | Lindqvist Law Office
lawyer: Lawyer | Astrid Lindqvist
date: Date | 2027-04-19 | date
@ The clients
one: First client | Wendell Osei
two: Second client | Clara Osei
work: What you'll do for both | prepare their wills, powers of attorney and health care directives | long
@ Where they might differ
differ: Where they might want different things | How much goes to Wendell's daughter from his first marriage\nWho's in charge if you both die\nWhat the one who's left can change later | lines
@ If it goes wrong
after? If they fall out | *none: The lawyer leaves both | one: The lawyer may stay with one of them
stay: Who the lawyer may stay with | Wendell Osei
pay? Who pays | *both: Both, together | half: Each pays half
---
# Consent to share a lawyer
**{one}** and **{two}** have asked **{firm}** (the **"Firm"**, or **"we"**) to {work}, for both of them together. {lawyer} will do the work. This says what that means. It's dated {date}.
## Why people do this {#why}
It's simpler, it costs less, and one lawyer sees the whole picture. It works well when you want the same things, or can work out the differences between you.
## What you give up {#risks}
a) **We can't take sides.** We can't push for one of you against the other. A lawyer of your own would tell you what's best for you alone. We can only tell you both what's best for you together.
b) You might want different things here:
- {differ}
c) We'll point out differences like these, and help you talk about them. If you can't agree, each of you needs a lawyer of your own.
> Make this list real. If you can't think of a difference between two clients, you haven't asked them enough.
## No secrets between you {#secrets}
a) **What either of you tells us about this, we can tell the other**, and we will if it matters. Please don't ask us to keep something from the other.
b) To everyone else, it's private.
c) If the two of you ever end up in court against each other, neither can stop the other from using what you told us.
## If it stops working {#split}
a) Either of you can end this for yourself at any time.
[after=none] b) If you fall out over this work, we'll stop representing both of you. Each of you would have to find, and pay, a new lawyer.
[after=one] b) If you fall out over this work, **you both agree today that we may go on representing {stay}**, even against the other, if the rules of our profession allow it then. The other would have to find, and pay, a new lawyer. What both of you told us stays as {#secrets} says.
> {after=one:Courts look hard at a promise like this. It holds up best when both people know law or business, and each had the chance to ask another lawyer.}{after=none:This is the safe choice, and the honest one for a couple.}
## Paying {#pay}
{pay=both:You're each responsible for the whole bill, whoever pays it.}{pay=half:Each of you pays half of each bill, and isn't responsible for the other half.} Who pays doesn't change who we work for: both of you, equally.
## Your consent {#yes}
Each of you has read this, had the chance to ask us questions alone, and been told that you can ask another lawyer first. Each of you agrees that we may represent both of you.
+sign first_client | {one}
+sign second_client | {two}
+sign firm | {firm} | by
`;
