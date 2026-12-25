export default String.raw`
slug: set-aside-default
title: Motion to set aside a *default*
name: Motion to set aside a default judgment
also: motion to vacate default judgment, motion to vacate judgment, reopen a default judgment, rule 60(b) motion, rule 55(c) motion, order to show cause to vacate
use: Asks the court to reopen a case you lost because no answer was filed in time.
kind: court
area: litigation
when: You find out, often from a frozen bank account, that you lost a case you never answered.
not: You still have time to answer. Do that today, with the [answer] or the [debt-lawsuit-answer].
sign: Your lawyer, or you if you have none. File it as soon as you find out: every week counts against you.
state: California | gives six months for a mistake. If you never got the papers it's two years, or 180 days after someone sends you notice of the judgment, whichever comes first.
state: New York | gives a year after you're served with the judgment. There's no limit if you were never properly served.
state: Texas | gives 30 days from the judgment to ask for a new trial. After that it's much harder.
law: Setting aside a default, before judgment | Fed. R. Civ. P. 55(c) | https://www.law.cornell.edu/rules/frcp/rule_55
law: California's reasons and deadlines | California Courts, Self-Help Guide | https://selfhelp.courts.ca.gov/legal-reasons-judge-can-set-aside-order
law: Reopening a judgment, and the one-year limit | Fed. R. Civ. P. 60(b) and (c) | https://www.law.cornell.edu/rules/frcp/rule_60
q: What does the judge look at? | Three things: why you didn't answer, how fast you acted once you knew, and whether you have a real defense. Say something about each.
q: I was never given the papers. Does that matter? | More than anything. A judgment against someone who was never properly served can be thrown out, whatever the reason and often however late.
q: Will it stop them taking my wages? | Not by itself. Ask for a stay in the same papers, as this one does, and bring them to the clerk in person.
with: answer, debt-lawsuit-answer, declaration, proposed-order
---
@ The case
court: Court | United States District Court, Southern District of New York
case_no: Case number | 1:27-cv-00412
plaintiff: Plaintiff | Harborline Foods, Inc.
defendant: Defendant | Coldstream Logistics, LLC
@ What happened
stage? How far it's gone | default: Default noted, but no judgment yet | *judgment: There's a judgment
on: Date of the default or judgment | 2027-05-04 | date
rule: Rule you're using | Rules 55(c) and 60(b) of the Federal Rules of Civil Procedure
served? Were you properly given the papers? | *no: No | yes: Yes, but there was a good reason
why: What went wrong | The papers were left with a security guard at a warehouse that the defendant had moved out of four months earlier. | long
knew: Date you found out | 2027-05-20 | date
how: How you found out | its bank told it that the account had been frozen | long
@ Your defense
defense: Your defense, with facts | The contract limits any claim to one month's storage, $9,200, and the plaintiff turned down replacement fish at cost on July 21, 2026. | long
stay? Is anyone collecting on it? | *yes: Yes. Ask the court to stop it for now | no: No
@ Who signs
lawyer: Lawyer signing, or you if you have none | Daniel Cho
bar: Bar number | New York bar no. 5550877
firm: Firm, address, phone and email | Cho Whitfield LLP\n9 Broad Street, 14th Floor, New York, NY 10004\n(555) 010-0190\ndaniel@chowhitfield.example | lines
client: Who they're signing for | the defendant
served_to: Who it's served on | Amelia Ortiz, Ortiz and Vance LLP, for the plaintiff
---
+caption Motion to set aside the {stage=default:default}{stage=judgment:default judgment}
{defendant}, the defendant, asks the court under {rule} to set aside the {stage=default:default noted}{stage=judgment:default judgment entered} on {on}, and to let it answer the complaint.
### What happened
1) {why}
2) {defendant} found out on {knew}, when {how}, and is filing this now.
> Dates do the work here. Attach proof of each one: the lease that ended, the envelope, the bank's letter.
### Why the court should reopen the case
[served=no] a) **The papers were never properly served.** A court has no power over someone who wasn't served in the way the rules ask for, so the {stage=default:default}{stage=judgment:judgment} can't stand.
[served=yes] a) **There was a good reason.** This was an honest mistake, not a choice to ignore the court.
b) **There's a real defense.** {defense} A copy of the proposed answer is attached.
c) **Nobody is harmed.** The plaintiff loses nothing but a win it didn't have to earn. No evidence has been lost, and the case is young.
d) **It was done quickly.** {defendant} acted as soon as it knew.
Courts would rather decide a case on its facts than on a missed date.
> You don't have to prove that you'd win. You have to show that there's something to have a trial about.
[stay=yes] ### Please stop collection for now
[stay=yes] The plaintiff is collecting on the judgment. {defendant} asks the court to stop that until it decides this motion, and to release money already frozen.
### What the defendant asks for
{defendant} asks the court to set aside the {stage=default:default}{stage=judgment:default judgment}, accept the attached answer, and grant anything else that's just.
Dated: ______________
+counsel
### Declaration
I'm the person named below. What this motion says about what happened, in points 1 and 2, is true, and I know it myself. I declare under penalty of perjury that this is true and correct.
Signed on: ______________
+sign declarant | Name of the person who knows the facts:
+served
`;
