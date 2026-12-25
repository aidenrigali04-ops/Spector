export default String.raw`
slug: authorization-letter
title: *Authorization* letter
name: Authorization letter
also: letter of authorization, authorization letter to pick up documents, authorization to act on my behalf, permission letter, letter authorizing someone to collect, third party authorization letter
use: Lets someone pick something up, sign for it or speak for you, once or for a short time.
kind: letter
area: estate-planning
when: You can't be there, and someone you trust can.
not: They'll sign contracts or deal with your money. Use the [limited-power-of-attorney].
not: It's for medical records. Use the [hipaa-authorization]. For a child's care, use the [child-medical-consent].
sign: You, the same way you sign your ID. A notary isn't usually needed, but some offices insist, so ask.
state: Everywhere | the office on the other side decides what it accepts. A two-minute call saves a second trip.
law: Letting someone deal with the IRS for you | IRS, Form 8821 | https://www.irs.gov/forms-pubs/about-form-8821
law: Letting someone get your mail | USPS, PS Form 3801 | https://about.usps.com/forms/ps3801.pdf
q: What should they bring? | This letter, their own ID, and a copy of yours.
q: Can I take it back? | Yes, any time. Tell them, and tell the office in writing.
with: limited-power-of-attorney, hipaa-authorization, child-medical-consent, personnel-file-request
---
@ You
me: Your full name | Ingrid Solheim
me_at: Your address and phone | 44 Harbor View Road, Portland, ME 04101, (555) 010-0173
id: ID you're attaching a copy of | Maine driver's license ending in 3308
date: Date | 2027-08-02 | date
@ The person you're sending
agent: Their full name | Kwame Mensah
agent_id: ID they'll show | passport ending in 9921
@ What they can do
to: Office or business | Registrar's Office, Casco Bay College
what? What are they doing? | *pick: Picking something up | speak: Speaking for me
item: What they're picking up | my sealed transcripts and my diploma | long
topic: What they can talk about | my application for a payment plan, account 118-20 | long
sign? Can they sign for me? | *yes: Yes, for this only | no: No
until: This ends on | 2027-08-13 | date
---
{me}
{me_at}
{date}
{to}
**Permission for {agent}**
To whom it may concern:
[what=pick] I give **{agent}** my permission to pick up {item} for me.
[what=speak] I give **{agent}** my permission to speak with you for me about {topic}. Please answer their questions as you'd answer mine.
{agent} will show you this ID: {agent_id}. {sign=yes:They can sign for me, but only for this.}{sign=no:They can't sign anything for me.}
> Name one thing, not "anything I need". An office is more likely to accept a small, clear permission.
This permission starts today and **ends on {until}**. It doesn't let {agent} make any other decision for me, or deal with my money.
I'm attaching a copy of my {id}. If you have a question, please call me.
Sincerely,
+sign me | {me}
> Cover all but the last four digits of any ID number on the copy, unless the office says that it needs them.
`;
