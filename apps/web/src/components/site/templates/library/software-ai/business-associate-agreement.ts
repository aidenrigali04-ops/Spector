export default String.raw`
slug: business-associate-agreement
title: HIPAA *business associate* agreement
name: Business associate agreement (HIPAA)
also: BAA, HIPAA agreement, business associate contract, HIPAA vendor agreement, HIPAA compliance contract, BAA for software vendors
use: Lets a health provider share patient information with a company that works for it, on the terms HIPAA requires.
kind: contract
area: business
when: Your software, billing, cloud, legal or IT service will see patients' information.
when: You run a practice, and a vendor will handle records for you.
not: No health information is involved. The [data-processing-agreement] covers ordinary personal data.
not: You're a patient who wants records sent to someone. Use the [hipaa-authorization].
sign: The provider or health plan, and the vendor, before any patient information changes hands.
state: Texas | counts far more businesses as covered than HIPAA does, and wants staff trained within 90 days.
state: California and Washington | have health privacy laws of their own that reach apps and websites HIPAA doesn't.
law: What the contract must say | 45 C.F.R. § 164.504(e) | https://www.law.cornell.edu/cfr/text/45/164.504
law: Security rules that bind the vendor directly | 45 C.F.R. § 164.314(a) | https://www.law.cornell.edu/cfr/text/45/164.314
law: The vendor's duty to report a breach | 45 C.F.R. § 164.410 | https://www.law.cornell.edu/cfr/text/45/164.410
q: Who is a business associate? | Any person or company that creates, gets, keeps or sends patient information to do a job for a provider or health plan. A cloud host counts, even if it never looks. A cleaner doesn't.
q: Do my own vendors need one? | Yes. If your hosting company or AI provider will hold the information, you need the same promises from it, in writing.
q: Can we use the data to train AI? | Not under this agreement as it stands. The choice below lets you use information with the identities taken out, and nothing more.
with: data-processing-agreement, saas-agreement, hipaa-authorization, ai-vendor-terms
---
@ Who
covered: Health provider or plan | Maple Street Pediatrics, PLLC
associate: Company that works for it | Northbeam Labs, Inc.
date: Date | 2027-02-01 | date
main: The main contract between them | the SaaS subscription agreement dated February 1, 2027 | long
@ The information
what: What the company does with it | stores appointment and visit records, sends reminders and prepares bills | long
strip? Using it with identities taken out | *no: Not allowed | yes: Allowed, to improve the service
@ Deadlines
report: Days to report a problem | 5 | number
access: Days to help with a patient's request | 10 | number
back: Days to return or destroy it at the end | 30 | number
---
# Business associate agreement
This agreement is made on {date} between **{covered}** (the **"Provider"**) and **{associate}** (the **"Associate"**). It's part of {main} (the **"Service Contract"**), and wins if the two disagree about patient information.
## What it's about {#about}
a) To do its job, the Associate {what}. That means it will create, get, keep or send protected health information for the Provider (**"PHI"**), on paper or electronically.
b) Words that HIPAA defines mean here what they mean in 45 C.F.R. Parts 160 and 164.
> If patient information never reaches the vendor, you don't need this. If it might, you do, and a missing one is a violation by itself.
## What the Associate may do {#uses}
a) Use and share PHI only to do its job under the Service Contract, as the law requires, or as this agreement says.
b) Use it for its own management and legal duties. It may share it for those only if the law requires it, or if whoever gets it promises in writing to keep it private, use it only for that, and report any breach.
c) Use and share only the least it needs.
d) Never sell it, use it for marketing, or do anything with it that the Provider itself couldn't do.
e) {strip=no:The Associate may not take the identities out and keep or use the result.}{strip=yes:The Associate may take the identities out in the way 45 C.F.R. § 164.514 describes, and use the result to improve its service. It won't try to identify anyone again, or let anyone else try.}
## Keeping it safe {#safe}
a) The Associate will use reasonable safeguards, and will follow the HIPAA Security Rule for electronic PHI. That includes a written risk assessment, access only for people who need it, encryption when it's stored and sent, and training.
b) **Its own vendors.** Anyone who handles PHI for the Associate must first agree in writing to the same limits as here.
c) If it does one of the Provider's own duties under the Privacy Rule, it will follow the rules that apply to the Provider.
## Reporting {#report}
a) The Associate will tell the Provider within {report} days after it learns of any use or sharing this agreement doesn't allow, any security incident, or a breach of unsecured PHI.
b) It will say what happened and when, whose information and what kind, what it's doing about it, and what patients should do. It will send the rest as it learns it.
c) Pings, port scans and failed log-ins happen all day and don't need a report of their own. This is notice of them.
d) If the Associate caused the breach, it pays the reasonable cost of telling patients and the government, and of a year's credit monitoring where that makes sense.
> Federal law allows up to 60 days, but the Provider's own clock may start sooner, so contracts ask for far less.
## Patients' rights {#rights}
Within {access} days of being asked, the Associate will give the Provider what it needs to let a patient see, copy or correct their records, or to list who they've been shared with. If a patient asks the Associate directly, it passes the request on.
## Government checks {#checks}
The Associate will open its practices, books and records about PHI to the Secretary of Health and Human Services, to check that HIPAA is being followed.
## What the Provider does {#provider}
The Provider will tell the Associate about any limit it has agreed to with a patient that matters here, and won't ask for anything HIPAA wouldn't let it do itself.
## Ending {#ending}
a) This lasts as long as the Service Contract, or as long as the Associate still has PHI, whichever is later.
b) If either side breaks an important part of this agreement, the other may give it 30 days to fix it, and then end this agreement and the Service Contract. If it can't be fixed, that can happen at once.
c) Within {back} days after the end, the Associate will return or destroy all PHI, copies and its vendors' copies included. If that truly can't be done, it will say why, keep protecting what's left, and use it for nothing else.
## Reading this {#reading}
If something here is unclear, it means what lets both sides follow HIPAA. If the law changes, they'll change this agreement to match. Nobody but the two sides gets rights under it.
+sign covered_entity | {covered} | by
+sign business_associate | {associate} | by
`;
