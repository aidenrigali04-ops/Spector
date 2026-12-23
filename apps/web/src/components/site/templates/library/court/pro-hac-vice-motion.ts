export default String.raw`
slug: pro-hac-vice-motion
title: Motion to appear *pro hac vice*
name: Motion for admission pro hac vice
also: pro hac vice motion, PHV application, out of state attorney admission, temporary admission of counsel, motion for admission of visiting attorney
use: Asks a court to let a lawyer from another state or district work on one case there.
kind: court
area: litigation
when: Your client is in a court where you aren't admitted.
not: You'll be there often. Apply for full admission, which costs little in many federal districts.
sign: The visiting lawyer, or a local lawyer who's admitted there, as the local rule says.
state: Every court | has its own rule, fee and form, and most want a certificate of good standing less than 30 or 90 days old.
state: Some courts | want a local lawyer on every paper, and at every hearing.
law: Working across state lines | Minn. R. Prof. Conduct 5.5 | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/5.5/
q: Can I sign anything before it's granted? | Look at the local rule. Many courts let you sign the first papers with "pro hac vice motion to be filed" after your name, and give you a week or two.
q: What sinks these? | An old certificate, a forgotten disciplinary matter, or a state's cap on how many you may have in a year. Say everything the form asks, however small.
with: notice-of-appearance, proposed-order, declaration
---
@ The case
court: Court | United States District Court, Southern District of New York
case_no: Case number | 1:27-cv-00412
plaintiff: Plaintiff | Harborline Foods, Inc.
defendant: Defendant | Coldstream Logistics, LLC
@ The visiting lawyer
visitor: Visiting lawyer | Ruth Calloway
visitor_firm: Their firm, address, phone and email | Calloway Stone LLP\n120 Peachtree Street, Atlanta, GA 30303\n(555) 010-0177\nruth@callowaystone.example | lines
bars: Courts they're admitted in, with dates | Georgia, November 2009, bar no. 118402\nUnited States District Court, Northern District of Georgia, January 2010 | lines
rule: Local rule | Local Civil Rule 1.3(c)
record? Any discipline, ever? | *no: No | yes: Yes
told: What happened | a private reprimand in Georgia in 2014 for a late filing, which is closed | long
others: Other pro hac vice cases here, past year | none
local: Local lawyer, if the court wants one | Daniel Cho, Cho Whitfield LLP
@ Who signs
client: Who they're signing for | the defendant
served_to: Who it's served on | Amelia Ortiz, Ortiz and Vance LLP, for the plaintiff
---
+caption Motion for admission pro hac vice
Under {rule}, {visitor} asks to appear in this case for {client}.
1) **Admitted in:**
- {bars}
2) **Good standing.** {visitor} is in good standing in each of them. A certificate from each state's highest court is attached.
3) **Discipline.** {record=no:{visitor} has never been convicted of a felony, and has never been censured, suspended, disbarred or denied admission by any court. No complaint is pending.}{record=yes:{visitor} tells the court this: {told}. No other complaint is pending.}
4) **Other cases here.** Motions like this one in the past 12 months: {others}.
5) **The rules.** {visitor} has read this court's local rules and will follow them, along with its rules of conduct, and accepts its power to discipline.
[local?] 6) **Local lawyer.** {local} is admitted here, will work on this case too, and can be served.
> Judges say yes to nearly all of these. The ones that fail left something out.
Dated: ______________
Respectfully submitted,
+sign visiting_lawyer | {visitor}
{visitor_firm}
For {client}
### Declaration
I declare under penalty of perjury that what this motion says about me is true and correct.
+sign visiting_lawyer | {visitor}
### Certificate of service
I served this motion through the court's e-filing system, or by mail where someone isn't on it, on {served_to}.
+sign server | Name of whoever served it:
`;
