export default String.raw`
slug: client-intake-form
title: Client *intake* form
name: Client intake form
also: new client form, legal intake questionnaire, law firm intake sheet, conflict check form, potential client questionnaire
use: Collects what you need before the first call: who's involved, what happened, what's due, and who to check for conflicts.
kind: form
area: business
when: Someone has called or written, and you're deciding whether you can help.
not: They've signed with you. Now they get the [engagement-letter-hourly].
sign: The person asking, to say that they've read the notice at the top. No fee and no commitment.
state: What they tell you | is confidential even if you never take the case. Read it, check conflicts, and don't let it spread through the office.
law: What you owe someone who only asked | Minn. R. Prof. Conduct 1.18 | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/1.18/
law: Conflicts with people you've worked for before | Minn. R. Prof. Conduct 1.9 | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/1.9/
q: Why ask for the names before the story? | Because if you're already on the other side, hearing the story can knock your whole firm out of the case. Check the names first.
q: How long should it be? | Two pages. Every question that you add loses somebody who needed a lawyer.
with: declination-letter, engagement-letter-hourly, conflict-waiver
---
@ Your firm
firm: Firm | Alder and Wren Law, PLLC
reach: Where to send it | intake@alderwren.example, or bring it with you | long
kind: What you handle | small business, leases, and employment
ask: Questions of your own | Has anyone sent you a letter from a lawyer?\nIs there a contract? Please attach it.\nWhat would a good result look like to you? | lines
---
^ **Before we talk**
{firm} // Please send this to {reach}
**You aren't our client yet, and we aren't your lawyers.** That starts only when both of us have signed an agreement. We'll keep what you write here private. Please **don't put details of what happened** in section 2 until we've checked the names in section 1.
> Put this notice at the top, not in the small print. It protects the person as much as it protects you.
### 1. Who's involved
|| | Name, and any other name used
| You | ______________________________
| Company, if it's about one | ______________________________
| The other side | ______________________________
| Their lawyer or insurer | ______________________________
| Family or partners involved | ______________________________
| Witnesses | ______________________________
Phone: ____________________ Best time: ____________________
Email that only you read: ______________________________
Address: ____________________________________________
[] It's safe to call and leave a message
[] It's safe to write to this email
> For someone leaving a violent home, a voicemail can be dangerous. Ask everyone, so that nobody has to explain.
### 2. What it's about
We handle {kind}.
In a few lines, what happened? ____________________________________________
____________________________________________
____________________________________________
When did it happen, or start? ____________________
Where? ____________________
### 3. What's coming up
**Please list every date you've been given:** court dates, answers due, meetings, deadlines in letters.
|| Date | What for
| ____________ | ______________________________
| ____________ | ______________________________
| ____________ | ______________________________
[] Someone has given me court papers. Date I got them: ____________________
[] I've filed a claim, a complaint or a report about this already
> The date they were served matters more than anything else on this form. Look at it first.
### 4. A few more questions
- {ask}
### 5. Have you worked with a lawyer on this?
[] No
[] Yes. Name: ______________________________ Are they still your lawyer? ____________
### 6. How did you hear about us?
______________________________
### Please sign
I understand that sending this doesn't make {firm} my lawyer, that nobody is watching my deadlines yet, and that I'm free to talk to other lawyers.
+sign person | Name:
### For the office
|| Step | By | Date
| Names checked for conflicts | |
| Deadlines noted | |
| Answer sent: yes, no, or referred to | |
`;
