export default String.raw`
slug: file-retention-policy
title: *File* retention policy
name: File retention policy
also: record retention policy law firm, client file destruction policy, document retention schedule law firm, closed file policy
use: Says what your office keeps, for how long, who may destroy it, and what must never be destroyed.
kind: record
area: business
when: Closed files are piling up, on shelves or on a server, and nobody dares to delete anything.
not: You're another kind of business. Use a [privacy-policy] and ask your accountant about tax records.
sign: The managing partner. Give it to everyone, and put it in your engagement agreements.
state: Trust account records | five years in many states, six in Minnesota, seven in New York and New Jersey. Most count from the end of the matter, and New York from the day of each entry.
state: Client files | many states set no number. Bar guidance runs from five to ten years. Your malpractice insurer has a view, so ask.
law: One state's rule for money records: six years | Minn. R. Prof. Conduct 1.15 | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/1.15/
law: What belongs to the client when you're done | Minn. R. Prof. Conduct 1.16 | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/1.16/
law: Destroying records to block a federal investigation is a crime | 18 U.S.C. § 1519 | https://www.law.cornell.edu/uscode/text/18/1519
q: Is a scan enough? | For most things, yes. Not for a will, a deed, a signed note, a stock certificate or anything else where the paper itself has value.
q: Can we just keep everything forever? | You can, but then you have to protect it forever, search it for every subpoena, and explain it after a data breach.
with: closing-letter, engagement-letter-hourly, firm-ai-policy, succession-plan
---
@ The firm
firm: Firm | Holloway Ferris, PLLC
date: Starts on | 2027-01-01 | date
who: Who's in charge of it | Joan Ferris
@ How long
file: Years to keep a client file | 7 | number
money: Years to keep trust account records | 7 | number
minor: Years after a child client turns 18 | 7 | number
tax: Years to keep the firm's own tax records | 7 | number
ask? Before destroying a file | *once: The closing letter was notice enough | write: Write to the client again
days: Days to wait for an answer | 60 | number
---
# File retention policy
This is how **{firm}** (the **"Firm"**) keeps and destroys files, from {date} on. **{who}** is in charge of it and answers questions about it.
## The idea {#idea}
We keep what clients, the rules and the law need us to keep, as long as they need it, and not longer. It covers paper, email, texts, cloud storage, backups, voicemail, recordings, and what's in our AI tools.
## How long {#time}
|| What | How long
| Client file | {file} years after the matter closes
| File of someone who was a child | until {minor} years after they turn 18, or {file} years after closing, whichever is later
| Trust account records: ledgers, bank statements, checks, monthly reconciliations | {money} years after the matter closes
| Criminal defense with a conviction | as long as the client is serving a sentence or can still challenge it, and at least {file} years
| Wills, trusts and estate plans | until the client dies and the estate is settled, or the originals are returned
| Bills and time records | {file} years
| Conflict records: names, matters and dates | always
| People who called but never became clients | 3 years
| The Firm's own tax and payroll records | {tax} years
> Change these numbers to fit your state and your insurer. Then follow them. A policy nobody follows is worse than none.
## When a matter closes {#close}
a) The lawyer sends a closing letter that says how long we keep the file, and returns originals.
b) Someone takes out duplicates, and notes the date when the file can go.
c) The file is closed in every place it lives: cabinet, server, email folder, phone, and the tools that we use.
## What we never destroy {#never}
- originals that have value of their own: wills, deeds, notes, stock certificates, passports, photographs
- **anything on hold**: a lawsuit, a claim against the Firm, an audit or an investigation, whether it has begun or only seems likely
- anything a client has asked for and hasn't received
- anything that belongs to someone we can't find, until {who} decides
## Destroying a file {#destroy}
a) When its date comes, a lawyer looks through the file, or its list of contents, and signs off.
[ask=once] b) The closing letter told the client when this would happen, so we don't write again.
[ask=write] b) We write to the client's last address and wait {days} days for an answer.
c) Paper is shredded. Digital files are deleted from every place, backups included, when those next roll over. A company that does this for us signs a promise to keep it confidential.
d) We keep a list forever: client, matter, date closed, date destroyed, and who signed off.
## Holds {#hold}
When a hold starts, {who} tells everyone in writing. **All destruction and automatic deletion stops for what it covers**, until {who} says in writing that it's over.
## Looking after this {#review}
{who} reads this policy again every January, runs one day a year for closing and clearing files, and reports to the partners.
+sign partner | {firm} | by
`;
