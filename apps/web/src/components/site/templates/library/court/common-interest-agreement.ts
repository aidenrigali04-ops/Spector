export default String.raw`
slug: common-interest-agreement
title: *Common interest* agreement
name: Common interest (joint defense) agreement
also: joint defense agreement, JDA, common interest privilege agreement, joint prosecution agreement, information sharing agreement between counsel
use: Lets lawyers on the same side of a dispute share secrets without losing the privilege.
kind: contract
area: litigation
when: Two or more parties with their own lawyers face the same opponent, and want to plan together.
not: One lawyer acts for everyone. Use the [joint-representation-consent].
not: You only want business information kept quiet. Use the [mutual-nda].
sign: Every lawyer, and better still every client. Do it before anything is shared.
state: New York | protects this only when a lawsuit is going on or can reasonably be expected.
state: Texas | goes further: it covers only sharing in a case that's already pending.
state: Delaware | reads it more widely, and can cover a deal too.
law: How federal courts decide what's privileged | Fed. R. Evid. 501 | https://www.law.cornell.edu/rules/fre/rule_501
law: Lawyers' notes and plans | Fed. R. Civ. P. 26(b)(3) | https://www.law.cornell.edu/rules/frcp/rule_26
q: Does the agreement create a privilege? | No. It proves that you meant to share in confidence, for a shared legal purpose. What you share has to be privileged to begin with.
q: Can it get my lawyer thrown off a case? | It has happened, when a partner in the group later switches sides. The part on conflicts below is there to stop it.
with: joint-representation-consent, protective-order, litigation-hold, mutual-nda
---
@ Who
first: First party | Coldstream Logistics, LLC
first_lawyer: Its lawyers | Cho Whitfield LLP
second: Second party | Arctic Unit Services, Inc.
second_lawyer: Second party's lawyers | Calloway Stone LLP
date: Date they started sharing | 2027-03-08 | date
@ What it's about
matter: The dispute | Harborline Foods, Inc. v. Coldstream Logistics, LLC, No. 1:27-cv-00412 in the Southern District of New York, and any claim about the same freezer | long
interest: What legal interest they share | showing that the freezer failed because of a power surge that neither could have prevented | long
not_shared: Where their interests differ | which of them has to pay if the freezer was badly repaired | long
days: Days' notice to leave | 5 | number
---
# Common interest agreement
**{first}**, through {first_lawyer}, and **{second}**, through {second_lawyer} (each a **"Member"**), make this agreement from {date}.
## The shared interest {#interest}
a) The Members are, or expect to be, in this dispute: {matter} (the **"Case"**).
b) They share a legal interest in {interest}. They want their lawyers to be able to work on it together, in confidence.
c) They don't share an interest in {not_shared}. Nothing shared about that is covered.
> Name the interest. Judges have refused to protect "a common interest in the outcome."
## Sharing {#sharing}
a) Nobody has to share anything. What a Member does share, and marks or plainly means as shared under this agreement, is **"Shared Material"**.
b) Sharing it doesn't give up any privilege or protection. Only the Member it came from can do that, and only for its own.
c) A Member uses Shared Material only for the Case. It shows it only to its lawyers, their staff and experts, and to people inside its own company who need it to direct the lawyers.
d) **Lawyers do the sharing.** The clients won't talk to each other about the Case without a lawyer there.
> When clients email each other directly, the protection usually fails.
## If someone asks for it {#asked}
A Member that gets a subpoena or a demand for Shared Material will tell the others within three business days, claim the protection, and wait for them to act, unless a court orders otherwise.
## Each lawyer has one client {#lawyers}
a) This doesn't make any lawyer the lawyer of another Member. No Member will say that it does.
b) No Member will use this agreement, or Shared Material, to try to have another Member's lawyer removed from this or any other case.
c) If a Member testifies, another Member's lawyer may question them, using anything except that Member's own Shared Material.
> Point (b) is the one people wish they'd had, when a former ally becomes a witness.
## Leaving {#leaving}
a) A Member may leave with {days} days' written notice. **A Member that starts to talk about settling on its own, or about helping the other side, leaves at once**, before it learns anything more.
b) It gives back or destroys Shared Material within 14 days, and keeps protecting what it knows. It doesn't have to say why it left.
## Small print {#print}
Shared Material that comes to light by mistake stays protected. A court may order someone to follow this agreement. Each Member has talked it over with its own lawyer. The agreement itself is confidential.
+law New York | the state and federal courts in New York County, New York
+sign first_member | {first} | by
+sign first_lawyer | {first_lawyer}
+sign second_member | {second} | by
+sign second_lawyer | {second_lawyer}
`;
