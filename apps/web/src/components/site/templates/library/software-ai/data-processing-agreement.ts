export default String.raw`
slug: data-processing-agreement
title: *Data processing* agreement
name: Data processing agreement (DPA)
also: DPA, data processing addendum, GDPR processor agreement, CCPA service provider agreement, data protection agreement
use: Sets the rules when one company handles people's personal information for another, as privacy laws require.
kind: contract
area: business
when: A supplier will store, see or work with your customers' or employees' personal information.
when: A customer's privacy team won't sign your contract without one.
not: The information is patients' health records and you work for a doctor or a health plan. HIPAA asks for its own agreement.
sign: The same people who signed the main contract. Sign before any information moves.
state: California | lists what this contract must say, point by point, and the list is longer than Europe's in places. This template covers both.
state: Virginia, Colorado, Connecticut and others | also require a contract like this one, with similar terms.
law: What the contract must say in Europe | GDPR, article 28 | https://gdpr-info.eu/art-28-gdpr/
law: What the contract must say in California | Cal. Code Regs. tit. 11, § 7051 | https://www.law.cornell.edu/regulations/california/11-CCR-7051
law: How fast Europe's authorities must hear about a breach | GDPR, article 33 | https://gdpr-info.eu/art-33-gdpr/
q: Who's who? | The company whose customers or employees they are decides why the information is used. Europe calls it the controller, California the business. The supplier only follows instructions: the processor, or service provider.
q: Do small companies need this? | If you have customers in Europe or the UK, usually yes, whatever your size. Many U.S. state laws apply only above a certain size, but bigger customers will ask you for it anyway.
q: What if information leaves Europe? | You also need an approved way to send it, most often the European Commission's standard contract clauses. Attach them, and fill in their annexes from the table here.
with: saas-agreement, privacy-policy, ai-vendor-terms
---
@ Who
client: Company whose information it is | Alder Grove Dental Partners, PLLC
provider: Supplier who handles it | Clearwell Reminders, Inc.
main: Main contract | the service agreement dated January 20, 2027 | long
date: Start date | 2027-02-01 | date
@ The information
people: Whose information it is | patients who have agreed to get reminders, and the Company's staff | long
kinds: What information | Names, phone numbers and email addresses\nAppointment dates and times\nStaff sign-in names | lines
why: Exactly what it's used for | sending appointment reminders by text and email, and showing the Company which were opened | long
where: Where it's kept | the United States
@ The rules
helpers: Suppliers the Supplier uses | A cloud hosting company, for storage\nA text message carrier, for sending | lines
days: Days' notice before adding another | 30 | number
breach: Hours to report a breach | 48 | number
end: Days to delete everything at the end | 30 | number
europe? Does it cover people in Europe or the UK? | *no: No | yes: Yes
---
# Data processing agreement
This agreement starts on {date} and is part of {main} between **{client}** (the **"Company"**) and **{provider}** (the **"Supplier"**). If the two disagree about personal information, this one decides.
## What this covers {#covers}
a) **"Personal Information"** means any information about a person that the Supplier handles for the Company.
|| The question | The answer
| Whose information it is | {people}
| What it's used for | {why}
| Where it's kept | {where}
| How long | As long as the main contract lasts, then {#end}
b) It includes:
- {kinds}
> Be exact in this table. California's rules say that pointing to "the services" in general isn't enough.
## Only what the Company asks {#instructions}
a) The Supplier will use Personal Information only for the purpose in {#covers}, and only as the Company's written instructions say. This agreement and the main contract are the first of them.
b) The Supplier will not:
- sell Personal Information, or share it with anyone for advertising
- keep, use or disclose it for any other purpose, its own included
- use it outside its direct business with the Company
- combine it with information it gets from anyone else, except where the law allows that
- use it to train or improve an artificial intelligence model
c) If the Supplier thinks an instruction breaks the law, it will say so right away. If a law makes it do something else with the information, it will tell the Company first, unless that law forbids it.
d) The Supplier will follow the privacy laws that apply to it and give Personal Information the level of protection they ask for. If it finds that it can't any longer, it will tell the Company within five business days.
## The people who see it {#staff}
Only staff who need Personal Information for this work will see it. Each has promised in writing to keep it confidential and has been trained to look after it.
## Security {#security}
The Supplier will protect Personal Information in ways that fit the harm its loss could do. At the least, it will:
- encrypt it when it's stored and when it travels
- ask for a second step when anyone signs in to where it's kept
- keep software up to date and fix serious weaknesses promptly
- record who looked at it and when
- keep backups and test that they work
- have someone independent test its security every year
## Other suppliers {#helpers}
a) The Company agrees that the Supplier may use:
- {helpers}
b) The Supplier will tell the Company {days} days before it adds or replaces one. If the Company has a fair reason to object and they can't solve it, the Company may end the affected service and get back the fees paid for the time left.
c) The Supplier will sign a contract with each that protects Personal Information as well as this one does, and answers to the Company for what they do.
## When people use their rights {#rights}
If someone asks to see, correct, delete or move their information, or to stop its use, the Supplier will pass the request to the Company within three business days and won't answer it on its own. It will then help the Company answer in time.
## If there's a breach {#breach}
a) If Personal Information is lost, changed, or seen by someone who shouldn't see it, the Supplier will tell the Company within {breach} hours of finding out. It won't wait until it knows everything.
b) It will say what happened, whose information and how much is involved, what could follow, and what it's doing. It will then help the Company tell the people and authorities who must be told.
c) If the breach came from the Supplier's failure to keep this agreement, it pays what those notices reasonably cost.
> European law gives the company 72 hours to tell the authorities, counted from when it finds out. The supplier's time has to fit inside that.
## Checking {#audit}
a) Once a year, and after any breach, the Supplier will answer the Company's written questions and share its latest independent security report.
b) If that isn't enough to show that this agreement is being followed, the Company may inspect, or send an auditor who has promised to keep things confidential, with 30 days' notice and without stopping the Supplier's work.
c) If the Company learns of a use this agreement doesn't allow, it may take reasonable steps to stop it and put it right, and the Supplier will show that it has.
## Help with risk reviews {#help}
If the law asks the Company to study the risks of using this information, or to consult an authority about it, the Supplier will give the facts it has.
[europe=yes] ## Information from Europe and the UK {#transfers}
[europe=yes] a) The Supplier will move information about people in Europe or the UK to another country only in a way their law allows.
[europe=yes] b) When that information goes to the Supplier in the United States, the European Commission's standard contractual clauses (Implementing Decision (EU) 2021/914), Module Two, are part of this agreement, and so is the UK's addendum to them. The table in {#covers} fills in their first annex, {#security} their second and {#helpers} their third. If the clauses and this agreement disagree, the clauses win.
[europe=yes] > Module Two is for a company sending information to its supplier. If the Supplier sends it on to its own supplier, that's Module Three.
## At the end {#end}
When the main contract ends, the Supplier will return Personal Information if asked, delete it within {end} days, and confirm that in writing. If a law makes it keep some, it will say which law, protect it, and use it for nothing else.
## How long this lasts {#term}
This agreement lasts as long as the Supplier has any Personal Information. The limits on liability in the main contract apply to it, unless the parties write otherwise here.
+sign company | {client} | by
+sign supplier | {provider} | by
`;
