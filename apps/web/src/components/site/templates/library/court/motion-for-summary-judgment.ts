export default String.raw`
slug: motion-for-summary-judgment
title: Motion for *summary judgment*
name: Motion for summary judgment
also: rule 56 motion, MSJ template, statement of undisputed facts, partial summary judgment motion, summary judgment brief
use: Asks the judge to decide without a trial, because the facts that matter aren't really in dispute.
kind: court
area: litigation
when: Discovery is done, or nearly, and the documents and testimony settle the point.
not: Two honest witnesses tell different stories about something that matters. That's what trials are for.
sign: Your lawyer, or you if you have none. The usual deadline is 30 days after discovery closes, unless your judge set another.
state: Local rules | almost always want the facts in a separate numbered statement, and some limit how many you may list.
state: Against someone without a lawyer | many courts make you send a plain warning about what happens if they don't answer.
law: The standard, and how to support a fact | Fed. R. Civ. P. 56 | https://www.law.cornell.edu/rules/frcp/rule_56
law: What the other side has to come up with | Celotex Corp. v. Catrett, 477 U.S. 317 (1986) | https://www.law.cornell.edu/supremecourt/text/477/317
law: Which disputes count | Anderson v. Liberty Lobby, Inc., 477 U.S. 242 (1986) | https://www.law.cornell.edu/supremecourt/text/477/242
law: More than some doubt | Matsushita Electric Industrial Co. v. Zenith Radio Corp., 475 U.S. 574 (1986) | https://www.law.cornell.edu/supremecourt/text/475/574
q: Can I ask for part of the case? | Yes, and it's often the smarter motion. Win on who broke the contract, and the trial is only about the money.
q: What loses these motions? | A fact with no page number behind it, or an argument that asks the judge to decide who's telling the truth.
with: requests-for-admission, declaration, proposed-order, motion-in-limine
---
@ The case
court: Court | United States District Court, Southern District of New York
case_no: Case number | 1:27-cv-00412
plaintiff: Plaintiff | Harborline Foods, Inc.
defendant: Defendant | Coldstream Logistics, LLC
@ The motion
who? Who's asking | *p: The plaintiff | d: The defendant
part? How much | all: The whole case | *part: Part of it
issue: The part you want decided | whether the defendant broke section 4 of the storage contract
short: Why you win, in three sentences | The contract said zero degrees or colder. The defendant's own log says 41 degrees for eleven hours, and its witness agreed that the log is right. That's a breach, whatever the parties think about the damages. | long
facts: Facts, each with its proof | The parties signed the contract on March 2, 2026. (Ex. 1; Admission 1)\nSection 4 required storage at zero degrees Fahrenheit or colder. (Ex. 1, § 4; Admission 2)\nOn July 18, 2026, freezer 3 reached 41 degrees and stayed above freezing for eleven hours. (Ex. 2; Mercer Dep. 61:4 to 62:18)\nThe health department ordered the goods destroyed on July 21, 2026. (Ex. 3; Park Decl. ¶ 9) | lines
points: Your arguments | The contract is clear, so what it means is a question for the court, and nobody claims that it was changed.\nThe defendant's own log proves the breach.\nThe freezer maker's fault doesn't excuse it. Section 4 has no exception for equipment that fails. | lines
other: What the other side will say, and your answer | They'll say the damages are disputed. They may be, but this motion doesn't ask the court to decide them. | long
@ Who signs
client: Who they're signing for | the plaintiff
---
+caption Motion for {part=part:partial }summary judgment, and argument
{who=p:{plaintiff}, the plaintiff,}{who=d:{defendant}, the defendant,} asks the court for summary judgment under Rule 56 of the Federal Rules of Civil Procedure {part=all:on every claim in the case}{part=part:on one question: {issue}}.
### Summary
{short}
### Facts that aren't in dispute
1) {facts}
> A page and a line for every fact. "The record shows" isn't proof. If you can't cite it, take it out.
### The rule
Summary judgment is right when "there is no genuine dispute as to any material fact and the movant is entitled to judgment as a matter of law." Fed. R. Civ. P. 56(a). A fact is material if it could change the outcome, and a dispute is genuine if a reasonable jury could find for the other side. __Anderson v. Liberty Lobby, Inc.__, 477 U.S. 242, 248 (1986).
Once the party asking has shown that, the other side can't rest on its pleadings. It has to point to specific facts. __Celotex Corp. v. Catrett__, 477 U.S. 317, 324 (1986). "Some metaphysical doubt" isn't enough. __Matsushita Electric Industrial Co. v. Zenith Radio Corp.__, 475 U.S. 574, 586 (1986).
> Now add your circuit's cases on this kind of claim, and the elements of the claim itself. Read each one before you cite it.
### Why there's nothing to try
a) {points}
### What the other side will say
{other}
> Meet their best point head-on. The judge will read it in their brief next week anyway.
### What we ask for
Judgment {part=all:on all claims}{part=part:on that question, leaving the rest for trial}, and anything else that's just.
Attached: the exhibits listed above, the declarations and deposition pages cited, and a proposed order.
Dated: ______________
+counsel
+served
`;
