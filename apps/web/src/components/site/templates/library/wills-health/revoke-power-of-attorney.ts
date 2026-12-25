export default String.raw`
slug: revoke-power-of-attorney
title: Cancel a *power of attorney*
name: Power of attorney cancellation
also: revocation of power of attorney, revoke POA, cancel power of attorney form, remove an agent
use: Takes back a power of attorney, and gives you a list to be sure everyone who saw it knows.
kind: record
area: estate-planning
when: You no longer trust your agent, your lives have changed, or you've picked someone new.
not: The person who signed it can't decide for themselves any more. Only a court can take it away then.
sign: You, in front of a notary, while you're of sound mind. Send it so that you can prove it arrived.
state: Recorded with the county? | Record this one too, in every county where the old one is on file.
state: Some states | end a husband's or wife's power by law when you file for divorce. Cancel it anyway.
law: One state's rule: put it in writing, and a new one doesn't cancel the old one by itself | Fla. Stat. § 709.2110 | https://m.flsenate.gov/Statutes/709.2110
law: To cancel one you gave for taxes | IRS, Instructions for Form 2848 | https://www.irs.gov/instructions/i2848
q: Do I have to give a reason? | No, and it's better not to.
q: What if my agent keeps using it? | Call the bank the same day. What a bank does before it hears from you may stand. After that, it's on them. If money is missing, call the police and adult protective services.
with: power-of-attorney, limited-power-of-attorney
---
@ You
me: Your full legal name | Harold James Whitcomb
address: Your address | 319 Volusia Avenue, Dayton, OH 45409 | long
@ What you're canceling
old: Date of the power of attorney | 2027-03-09 | date
agent: Agent whose power ends | Susan Whitcomb Lane
agent_address: That person's address | 44 Far Hills Avenue, Kettering, OH 45429 | long
what? What it covers | *money: Money and property | health: Health care | both: Both
filed: County where it's recorded, if anywhere | Montgomery County, Ohio, document 2027-018834
@ What's next
new? Have you named someone new? | *yes: Yes | no: Not yet
next: New agent | Aaron Whitcomb, of Columbus, Ohio
date: Date | 2028-01-14 | date
told: Who's getting a copy | Miami Valley Credit Union, Far Hills branch\nDr. Paul Sandoval\nEdith Shaw\nThe county recorder | lines
---
# Cancellation of power of attorney
I, **{me}**, of {address}, cancel the power of attorney for {what=money:money and property}{what=health:health care}{what=both:money, property and health care} that I signed on {old}, naming **{agent}** as my agent.
## What this means {#means}
a) From {date}, {agent} has no power to act for me, sign for me or see my {what=money:financial}{what=health:health}{what=both:financial or health} information. The same goes for anyone named in it as a second choice.
b) I also cancel every other power of attorney I've given {agent}, on anyone's form.
[filed?] c) The old one is recorded: {filed}. This cancellation is to be recorded in the same place.
> Check for the bank's own form, too. People cancel the big document and forget the card they signed at the branch.
## To {agent} {#agent}
Please, within 10 days of getting this:
- stop using the power of attorney, and return every original and copy
- return my cards, checks, keys, passwords, papers and property
- send me a list of everything you did with my {what=health:care}{what!=health:money and property} under it, with the receipts you have
What you did properly before you got this still stands.
## To everyone else {#others}
Please don't accept {agent}'s signature for me after you've received this. {new=yes:My new agent is {next}, under a separate document.}{new=no:Please deal only with me for now.}
### My signature
I'm of sound mind, and I'm signing this freely.
+sign principal | {me}
+notary {me}
=== Who has been told
|| Who | How it was sent | Date | They said they got it
| {agent}, {agent_address} | | |
Everyone else who may have seen the old one:
- {told}
> Send it by certified mail or hand it over and get a signature. The date they learned of it decides who pays for what happens next.
`;
