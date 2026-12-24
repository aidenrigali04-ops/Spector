export default String.raw`
slug: robocall-letter
title: *Robocall* and spam text demand letter
name: Robocall and spam text demand letter
also: TCPA demand letter, stop robocalls letter, do not call letter, spam text complaint letter, unwanted calls letter, telemarketing demand letter, revoke consent to call
use: Tells a company to stop its calls and texts, lists every one, and asks for what the law says each is worth.
kind: letter
area: litigation
when: You know which company it is, and it called or texted you with a robot, a recording, or after you said stop.
not: It's a collector calling about a debt. Use the [stop-contact-letter].
not: It's a scam with a fake number. There's nobody to write to. Report it at donotcall.gov.
sign: The person whose number it is.
state: Florida | has its own law too. For texts, reply STOP and wait 15 days before you sue.
state: Every state | small claims court is open for this, and many people use it.
law: $500 for each call, up to $1,500 | 47 U.S.C. § 227 | https://www.law.cornell.edu/uscode/text/47/227
law: They have 10 business days to stop | 47 C.F.R. § 64.1200 | https://www.law.cornell.edu/cfr/text/47/64.1200
law: Florida's own rules | Fla. Stat. § 501.059 | https://m.flsenate.gov/Statutes/501.059
q: What counts? | Recorded or computer voices to a cell phone without your OK, and more than one sales call in a year to a number on the Do Not Call list.
q: I gave them my number once. Did I agree? | Maybe, at first. You can take it back at any time, in any clear way: "stop" is enough.
q: How long do I have? | Four years from each call, under the federal law.
with: stop-contact-letter, demand-for-payment, small-claims-statement, cancel-membership
---
@ You
me: Your name and address | Winston Clarke\n902 Sandpiper Way\nTampa, FL 33602 | lines
signer: Who signs | Winston Clarke
phone: The number they call | (555) 010-0176
list? Is it on the Do Not Call list? | *yes: Yes | no: No
listed: Date you put it there | 2024-05-02 | date
date: Date | 2027-03-08 | date
@ The company
to: Company and address | SunBridge Solar Group, LLC\nLegal Department\n4000 Westshore Boulevard\nTampa, FL 33609 | lines
before: What you had to do with them, or "nothing" | nothing. I've never been a customer or asked for a quote | long
@ The calls
calls: Each call or text: date, time, number, what it said | January 12, 2027, 10:14 a.m., from (555) 010-0190: a recording about solar tax credits\nJanuary 19, 6:02 p.m., same number: a text, "Homeowners in Tampa are saving"\nFebruary 3, 11:40 a.m., same number: the same recording | lines
stop: When and how you told them to stop | January 19, 2027, by answering STOP to the text | long
count: How many calls and texts | 3 | number
ask: Amount you're asking for | 1500 | money
by: Pay by | 2027-04-05 | date
---
{me}
{date}
**By certified mail**
{to}
**Stop calling {phone}, and pay for the calls you've made**
To whom it may concern:
**Don't call or text {phone} again.** I don't agree to it, and if you think that I ever did, I'm taking it back today.
I've had {count} calls or texts from you:
- {calls}
> Take screenshots before you block the number. Your phone company's record shows calls, but not what they said.
{list=yes:The number has been on the National Do Not Call Registry since {listed}. }My dealings with you before this: {before}. I told you to stop: {stop}.
### What the law says
The Telephone Consumer Protection Act, 47 U.S.C. § 227, sets $500 for each call or text that breaks it, and up to $1,500 for each one made knowingly.
### What I'm asking for
a) Stop now, and confirm it in writing.
b) Pay me **{ask}** by {by}, which settles these calls and nothing later.
c) Send me your written do-not-call policy, which you have to give to anyone who asks.
d) Tell me where you got my number, and what proof of consent you say you have.
e) Keep every record of calls and texts to this number.
> Ask for d even if you don't care. A company with no proof of consent usually pays.
If I don't hear from you, I'll file in court, and complain to the Federal Communications Commission and the attorney general.
Sincerely,
+sign me | {signer}
`;
