export default String.raw`
slug: motion-to-dismiss
title: Motion to *dismiss*
name: Motion to dismiss
also: 12(b)(6) motion, motion to dismiss for failure to state a claim, personal jurisdiction motion, improper venue motion, rule 12 motion
use: Asks the court to end a case early, because of what the complaint says or where it was filed.
kind: court
area: litigation
when: The complaint wouldn't win even if every word were true, or you've been sued in the wrong court.
not: You only disagree about what happened. That's for the [answer], and later for a [motion-for-summary-judgment].
sign: Your lawyer, or you if you have none. **It's due when your answer would be**, usually 21 days after you were served. It puts the answer on hold.
state: Local rules | set page limits, and many want the argument in a separate brief. Some judges want a letter before you file.
state: State courts | have their own version, often called a demurrer.
law: The seven reasons, and which ones you lose by waiting | Fed. R. Civ. P. 12 | https://www.law.cornell.edu/rules/frcp/rule_12
law: Facts that make a claim plausible | Ashcroft v. Iqbal, 556 U.S. 662 (2009) | https://www.law.cornell.edu/supct/html/07-1015.ZS.html
law: Where a company can be sued over anything | Daimler AG v. Bauman, 571 U.S. 117 (2014) | https://www.law.cornell.edu/supremecourt/text/11-965
law: Where it can be sued over what it did there | Ford Motor Co. v. Montana Eighth Judicial District Court, 592 U.S. 351 (2021) | https://www.law.cornell.edu/supremecourt/text/19-368
q: Can I raise more than one reason? | Yes, and you should raise them together. Leave out jurisdiction, venue or service here, and you've given them up.
q: If I win, is it over? | Not always. Judges often let the plaintiff try again. Ask for a dismissal "with prejudice" only if you can say why a new complaint couldn't fix it.
q: Can I attach documents? | Only what the complaint relies on, such as the contract, and public records. Anything else can turn it into a motion for summary judgment.
with: answer, proposed-order, motion-for-extension, federal-complaint
---
@ The case
court: Court | United States District Court, Southern District of New York
case_no: Case number | 1:27-cv-00412
plaintiff: Plaintiff | Harborline Foods, Inc.
defendant: Defendant | Coldstream Logistics, LLC
@ The motion
ground? The main reason | *claim: The facts don't add up to a claim | power: The court has no power over us | place: It's the wrong district | served: We weren't properly served | kind: It isn't a federal case
short: The reason in two sentences | The contract that the complaint attaches limits every claim to one month's storage fee. The complaint asks for twenty times that, and doesn't say why the limit wouldn't apply. | long
story: What the complaint says | The parties signed a storage contract on March 2, 2026. Complaint ¶ 7.\nA freezer failed on July 18, 2026. Complaint ¶ 8.\nThe plaintiff's goods were destroyed. Complaint ¶ 10. | lines
points: Your arguments | Section 11 of the contract caps damages at $9,200, and New York courts enforce limits like that between businesses.\nThe complaint doesn't claim gross negligence or intent, the only things that could lift the limit.\nThe demand for lost customers is ruled out by section 12. | lines
end? How you'd like it to end | *open: Dismissed, and they may try again | shut: Dismissed for good
@ Who signs
lawyer: Lawyer signing, or you if you have none | Daniel Cho
bar: Bar number | New York bar no. 5550877
firm: Firm, address, phone and email | Cho Whitfield LLP\n9 Broad Street, 14th Floor, New York, NY 10004\n(555) 010-0190\ndaniel@chowhitfield.example | lines
client: Who they're signing for | the defendant
@ Sending it to the other side
served_to: Who it's served on | Amelia Ortiz, Ortiz and Vance LLP, for the plaintiff
---
+caption Defendant's motion to dismiss, and argument
{defendant}, the defendant, asks the court to dismiss the complaint under Rule {ground=claim:12(b)(6)}{ground=power:12(b)(2)}{ground=place:12(b)(3)}{ground=served:12(b)(5)}{ground=kind:12(b)(1)} of the Federal Rules of Civil Procedure.
### Summary
{short}
> If the judge read only this paragraph, would they know why you win? Write it last.
### What the complaint says
The court takes the complaint's facts as true at this stage. It says:
- {story}
### The rule
[ground=claim] A complaint needs "enough facts to state a claim to relief that is plausible on its face." __Bell Atlantic Corp. v. Twombly__, 550 U.S. 544, 570 (2007). "Threadbare recitals of the elements of a cause of action, supported by mere conclusory statements, do not suffice." __Ashcroft v. Iqbal__, 556 U.S. 662, 678 (2009). The court can also read a document that the complaint attaches or relies on.
[ground=power] The plaintiff has to show that the court has power over the defendant. A court can hear any claim against a company where it's at home, normally where it's incorporated and where it has its main office. __Daimler AG v. Bauman__, 571 U.S. 117, 137 (2014). Anywhere else, the claim has to arise out of or relate to what the defendant did there. __Ford Motor Co. v. Montana Eighth Judicial District Court__, 592 U.S. 351, 359 (2021).
[ground=place] A case has to be filed where a defendant lives, if all of them live in that state, or where a substantial part of the events happened. 28 U.S.C. § 1391(b). If it wasn't, the court must dismiss it or, if justice calls for that, send it where it belongs. 28 U.S.C. § 1406(a).
[ground=served] Until a defendant is properly served or gives up the point, the court can't act against it. __Murphy Bros., Inc. v. Michetti Pipe Stringing, Inc.__, 526 U.S. 344, 350 (1999). Rule 4 says who can be handed the papers, and how. The plaintiff has to show that it was followed.
[ground=kind] Federal courts are "courts of limited jurisdiction." __Kokkonen v. Guardian Life Insurance Co. of America__, 511 U.S. 375, 377 (1994). A case is presumed to fall outside that limit, and whoever brings it has to show otherwise.
> Add the cases from your own circuit. Then open every one of them, read it, and check that it's still good law. Your signature says that you did.
### Why the complaint should be dismissed
a) {points}
> One point to a paragraph, strongest first. Quote the complaint against itself, with paragraph numbers.
### What the defendant asks for
{defendant} asks the court to dismiss the complaint {end=open:without prejudice}{end=shut:with prejudice, because no new facts could fix what's wrong with it}, and to grant anything else that's just.
Dated: ______________
+counsel
+served
`;
