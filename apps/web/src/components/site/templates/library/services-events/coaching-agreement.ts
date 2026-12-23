export default String.raw`
slug: coaching-agreement
title: *Coaching* agreement
name: Coaching agreement
also: life coaching contract, business coaching agreement, executive coaching contract, career coach contract, health coaching agreement, coaching client agreement
use: Makes clear what coaching is, what it isn't, what it costs, and that nobody guarantees a new life by June.
kind: contract
area: business
when: You coach people on work, life, money habits or leadership, or you're hiring someone who does.
not: You give therapy, medical, legal or investment advice. Those need licenses, and other contracts.
sign: The client and the coach. If an employer pays, have it sign as well.
state: Titles | words like therapist, counselor and psychologist are protected in every state. A coach can't use them.
state: Promises about income | "You'll double your revenue" can bring the Federal Trade Commission, unless you can prove it.
law: Claims have to be true and backed up | 15 U.S.C. § 45 | https://www.law.cornell.edu/uscode/text/15/45
law: Cards that are charged every month | 15 U.S.C. § 8403 | https://www.law.cornell.edu/uscode/text/15/8403
q: Is what I say to a coach secret? | It's private under this contract. But it isn't protected in court the way it is with a lawyer, a doctor or a therapist.
q: What should I ask before I sign? | Who they've helped, what changed for them, and what happens to your money if you stop halfway.
with: consulting-agreement, tutoring-agreement, personal-training
---
@ The people
coach: Coach | Verity Blackwood Coaching, LLC
client: Client | Raj Malhotra
date: Date | 2027-02-01 | date
@ The coaching
about: What it's about | moving from engineer to manager, and learning to delegate
goal: How we'll know that it worked | Raj's team ships without him in every meeting, and he's home by six four days a week. | long
count: Number of sessions | 12 | number
length: Minutes each | 50 | number
often: How often | every two weeks, by video
between: Between sessions | short emails, answered within two business days
@ The money
price: Price | 3600 | money
pay? Paid | once: All now | *parts: In monthly parts
part: Each month | 600 | money
parts: Number of months | 6 | number
notice: Hours' notice to move a session | 24 | number
@ Who's paying
payer? Who pays | *client: The client | boss: The client's employer
boss: Employer | Halcyon Instruments, Inc.
---
# Coaching agreement
**{client}** (the **"Client"**) is hiring **{coach}** (the **"Coach"**) for {about}. This is dated {date}.
## What we'll do {#work}
a) We'll have {count} sessions of {length} minutes, {often}.
b) Between sessions: {between}.
c) What we're working toward: {goal}
d) After every fourth session we stop and ask whether this is working. If it isn't, we change it or end it.
> A goal that somebody else could check is worth ten that only feel good.
## What coaching isn't {#not}
a) **The Coach isn't a therapist, a doctor, a lawyer or a financial adviser**, and doesn't act as one.
b) If something comes up that needs one, the Coach will say so. Coaching can go on next to therapy, and doesn't replace it.
c) The Client decides what to do, and is responsible for it.
d) **The Coach can't promise a result**, such as a job, an income or a relationship.
If you're thinking about hurting yourself, call or text 988 right away. A coach isn't the right person for that night.
## Money {#money}
[pay=once] a) The price is **{price}**, paid before the first session.
[pay=parts] a) The price is **{price}**: {part} a month for {parts} months. Then the payments stop by themselves.
b) A session can be moved with {notice} hours' notice. With less, it counts as used, unless there's an emergency.
c) **The Client can stop at any time**, and pays only for sessions already held and one more. The rest is paid back within 14 days.
d) If the Coach stops or can't go on, every unused session is paid back.
## Private {#private}
a) The Coach keeps what the Client says private, and won't use the Client's name or story without a written yes.
b) The Coach may speak up if someone is in danger, or if a court orders it. Coaching isn't protected by law the way therapy is.
[payer=boss] c) **{boss}** is paying. It'll be told how many sessions took place, and nothing else that was said, unless the Client is in the room or agrees.
## Whose materials {#materials}
Worksheets and recordings from the Coach are for the Client's own use. What the Client writes in them belongs to the Client.
+disputes Texas | the state courts in Travis County, Texas
+general
+sign client | {client}
+sign coach | {coach} | by
[payer=boss] +sign payer | {boss} | by
`;
