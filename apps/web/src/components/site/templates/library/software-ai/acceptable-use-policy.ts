export default String.raw`
slug: acceptable-use-policy
title: *Acceptable use* policy
name: Acceptable use policy
also: AUP, fair use policy, platform rules, network use policy, prohibited uses policy
use: Says what customers may not do with your service, and what happens when someone does it anyway.
kind: record
area: business
when: Customers can send messages, store files, run code or generate content with your service.
not: You want rules for people talking to each other. Use the [community-guidelines].
sign: Nobody signs it by itself. Link to it from the [saas-agreement] or your [website-terms], and say there that customers must follow it.
law: Getting into a computer without permission is a federal crime | 18 U.S.C. § 1030 | https://www.law.cornell.edu/uscode/text/18/1030
law: Rules for sending marketing email | 15 U.S.C. § 7704 | https://www.law.cornell.edu/uscode/text/15/7704
q: Why not put this in the main contract? | Because it changes more often. A new kind of abuse turns up, you add a line, and nobody has to sign the contract again.
q: Should we warn people before we cut them off? | Yes, unless waiting would hurt someone. A warning keeps good customers who made a mistake, and it looks better if a dispute ends up in court.
with: saas-agreement, website-terms, community-guidelines
---
@ Your service
company: Company | Brightwater Mail, Inc.
service: Name of the service | Brightwater
report: Where to report abuse | abuse@brightwater.example
date: Date the policy starts | 2027-02-01 | date
@ What applies to you
email? Can customers send messages? | *yes: Yes | no: No
makes? Can customers make things with AI? | *yes: Yes | no: No
limits: Limits on use | 50,000 messages a day on each account\n100 requests a second\nFiles of up to 2 GB | lines
warn: Days to fix a problem after a warning | 3 | number
---
# Acceptable use policy
**This policy starts on {date}.** It's part of your agreement with {company} and covers everyone who uses {service} through your account. If someone you gave access to breaks it, we treat it as if you did.
## Don't break the law {#law}
Don't use {service} for anything illegal, or to help someone else do something illegal. That includes fraud, selling what you aren't allowed to sell, and sharing material that sexually exploits children, which we report to the authorities every time.
## Don't hurt people {#people}
Don't use {service} to threaten, stalk or harass anyone, to share someone's private or intimate information without their consent, to push people toward harming themselves or others, or to attack people for who they are.
## Don't attack systems {#systems}
a) Don't send viruses, steal passwords, or flood a system so that it stops working.
b) Don't try to get into accounts, data or networks that aren't yours, ours included. If you find a weakness, tell us and don't use it.
c) Don't hide where your traffic comes from in order to do any of this.
[email=yes] ## Don't send spam {#spam}
[email=yes] a) Send marketing messages only to people who asked for them. Don't use lists you bought, rented or copied from the web.
[email=yes] b) Say truthfully who you are and what the message is about. Include your postal address and a working way to stop the messages, and stop within 10 business days when someone asks.
[email=yes] c) Get written consent before you send marketing texts or recorded calls, including calls that use an artificial voice.
[email=yes] > Federal law sets most of these rules, and the fines are counted for each message.
[makes=yes] ## Don't misuse AI {#ai}
[makes=yes] Don't use the AI features to:
[makes=yes] - make pictures, sound or video of a real person that could fool people about what they said or did, or that show them naked or in a sexual scene
[makes=yes] - make political or commercial messages that pretend to come from someone else
[makes=yes] - decide whether a person gets a job, a loan, a home, insurance or medical care without a person reviewing it
[makes=yes] - build weapons, or get around the safety limits we've set
[makes=yes] - pass off what a machine made as a person's work where that would deceive someone
## Respect other people's work {#copying}
Don't store or share something that infringes someone's copyright, trademark, privacy or other rights. We remove it when we're properly told, and close the accounts of people who do it again and again.
## Use a fair share {#limits}
These limits keep {service} fast for everyone:
- {limits}
If you need more, ask. We'd rather sell you a bigger plan than slow you down.
## Reporting a problem {#report}
Write to {report}, with links and dates if you have them. We read every report. We don't tell the person who you are unless the law makes us.
## What we do about it {#action}
a) Usually we write to you first and give you {warn} days to fix it.
b) If someone could be hurt, if the law says so, or if it's putting {service} at risk, we may remove content or suspend the account at once, and tell you afterwards.
c) For serious or repeated problems we close the account. You can ask us to look again by replying to the message we sent, and someone who didn't make the first decision will answer.
> A second look by someone new catches honest mistakes, and shows that you treat people fairly.
## Changes {#changes}
We'll update this policy as new problems come up. If a change affects how you already use {service}, we'll tell you at least 30 days before, unless there's an emergency.
`;
