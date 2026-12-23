export default String.raw`
slug: subpoena-objections
title: Objections to a *subpoena*
name: Objections to a subpoena for documents
also: response to subpoena, objection to subpoena duces tecum, rule 45 objections, motion to quash subpoena, third party subpoena response
use: Tells a lawyer who sent you a subpoena what you will and won't hand over, before the deadline.
kind: court
area: litigation
when: You aren't part of the lawsuit, and a subpoena asks you for papers or files.
not: You're a party to the case. You answer [document-requests] instead.
not: It came from a grand jury or a government agency. Call a lawyer today.
sign: You or your lawyer. Send it to the lawyer who signed the subpoena, not to the court.
state: State court subpoenas | follow the state's own rule and deadline, which can be shorter.
state: Records about patients, students or customers | often can't go out on a subpoena alone.
law: What you can object to, and when | Fed. R. Civ. P. 45(d) | https://www.law.cornell.edu/rules/frcp/rule_45
law: Patients' records and subpoenas | 45 C.F.R. § 164.512(e) | https://www.law.cornell.edu/cfr/text/45/164.512
q: What's the deadline? | Fourteen days after you got it, or the date it gives for handing things over, whichever comes first. Miss it, and you may lose the right to object.
q: Can I just ignore it? | No. A judge can hold you in contempt. An objection, on time, is the safe way to say no.
q: Who pays for all this work? | Often you, at first. But the sender must avoid putting an undue burden on you, and a judge can make them pay real costs. Ask before you start.
q: Do I still have to turn up to testify? | Yes. This stops only the handing over of papers. To avoid a deposition you need an agreement, or a motion to quash.
with: document-requests, protective-order, privilege-log, litigation-hold
---
@ The case
court: Court | United States District Court, Southern District of New York
case_no: Case number | 1:27-cv-00412
plaintiff: Plaintiff | Harborline Foods, Inc.
defendant: Defendant | Coldstream Logistics, LLC
@ The subpoena
you: Who got the subpoena | Arctic Unit Services, Inc.
got: Date you got it | 2027-05-03 | date
due: Date it wants the papers | 2027-05-24 | date
from: Who sent it | Amelia Ortiz, Ortiz and Vance LLP, for the plaintiff
@ What you object to
broad: Requests that ask for too much, and why | Request 2 asks for every service record since 2015 for all 340 of our customers. Only one of them is in this case.\nRequest 5 asks for "all communications" with no subject. | lines
private: Private things it asks for | Request 4 asks for our prices and other customers' names. | long
cost: What it would cost you | about 60 hours of staff time, and $4,800 for a company to pull old email | long
priv? Does it ask for anything privileged? | *yes: Yes | no: No
far? Is the place more than 100 miles away? | *no: No | yes: Yes
@ What you'll give
will: What you will hand over, and when | The service, alarm and repair records for freezer 3 at the Newark warehouse from January 1 to July 31, 2026, by email, by May 24, 2027 | long
@ Who signs
client: Who they're signing for | Arctic Unit Services, Inc.
---
+caption Objections to a subpoena
{you} isn't a party to this case. It got a subpoena on {got} from {from}, asking for papers by {due}. Under Rule 45(d)(2)(B), it objects.
### What it will hand over
{will}. Handing this over doesn't give up any objection.
> Offer something. A judge who sees a reasonable offer rarely makes a non-party do more.
### What it objects to
[far=yes] a) **Too far.** It asks for papers to be delivered more than 100 miles from where {you} works, which Rule 45(c)(2) doesn't allow.
b) **Too much.**
- {broad}
c) **Too costly.** Doing all of it would take {cost}. Rule 45(d)(1) says that whoever sends a subpoena must take care not to put an undue burden on the person who gets it. If the plaintiff or defendant wants more, {you} asks to be paid for it first.
d) **Private.** {private} It won't hand this over without a protective order that keeps it confidential.
[priv=yes] e) **Privileged.** It won't hand over messages with its lawyers, or their notes. If anything else is held back for that reason, it will send a list, as Rule 45(e)(2) asks.
f) **Available elsewhere.** Much of this can be had from the parties themselves, who have to hand it over without a subpoena.
> Say which request each objection goes with. "Objects to all requests as overbroad" gets you nothing.
### What happens next
{you} won't hand over anything it has objected to unless the parties agree or the court orders it. It has kept everything that the subpoena asks for. Its lawyer is glad to talk about a shorter list.
Dated: ______________
+counsel
+served
`;
