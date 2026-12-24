export default String.raw`
slug: firm-ai-policy
title: *AI policy* for a law firm
name: Law firm AI policy
also: law firm generative AI policy, AI use policy lawyers, artificial intelligence policy small law firm, ChatGPT policy for lawyers
use: Tells everyone in the office which AI tools they may use, what may go into them, and who checks the result.
kind: record
area: business
when: Someone in your firm is already using AI, which means your firm is.
not: You run another kind of business. Use the [ai-use-policy].
sign: The managing partner signs it, and everyone else signs that they've read it.
state: Your state's bar | probably has an opinion by now. Read it, and add what it asks for.
state: Courts | hundreds of filings with invented cases have been caught. Some judges want AI use disclosed, and fines are common.
law: Know the tools you use | Minn. R. Prof. Conduct 1.1 | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/1.1/
law: Keep client information confidential | Minn. R. Prof. Conduct 1.6 | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/1.6/
law: Never cite what isn't real | Minn. R. Prof. Conduct 3.3 | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/3.3/
law: Supervise assistants, human or not | Minn. R. Prof. Conduct 5.3 | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/5.3/
law: What a signature on a filing promises | Fed. R. Civ. P. 11(b) | https://www.law.cornell.edu/rules/frcp/rule_11
q: Shouldn't we just forbid it? | People will use it anyway, on their own phones, with your clients' names in it. A short list of approved tools is safer than a ban.
q: What's the rule that matters most? | Nobody files a citation that they haven't opened and read.
with: ai-use-consent, engagement-letter-hourly, ai-use-policy, file-retention-policy
---
@ The firm
firm: Firm | Holloway Ferris, PLLC
date: Starts on | 2027-01-04 | date
who: Who's in charge of it | Joan Ferris
@ The tools
ok: Approved tools, and what for | Spector: research, drafting and reviewing documents, client information included\nThe transcription tool in our phone system: internal calls only | lines
no: Not allowed for work | Free chat apps, on any device\nBrowser add-ons that read the page\nAnything that joins a client call to take notes, unless the client has said yes | lines
@ The rules
consent? Clients | *ask: Ask each client before their information goes in | tell: Tell clients, and let them say no
court? Filings | *say: Tell the court whenever AI helped write it | rule: Tell the court when its rules ask for it
log? Keep a record of AI use on a matter? | *yes: Yes, a line in the file | no: No
---
# AI policy
This is how **{firm}** (the **"Firm"**) uses artificial intelligence, from {date} on. It covers everyone here: lawyers, staff, interns and freelancers. **{who}** is in charge of it. If you aren't sure, ask first.
## The idea {#idea}
AI can make us faster. It can't be responsible for anything. **You're responsible for whatever you send, file or say, however it was made.**
## Which tools {#tools}
a) You may use these:
- {ok}
b) You may not use these for work:
- {no}
c) To add one, ask {who}. Before saying yes, we read its terms and check that it doesn't train on what we put in, keeps our information apart, lets us delete it, and tells us about a breach.
> Read the terms of the paid version, not the free one. They're often two different promises.
## What may go in {#in}
a) **Client information goes only into approved tools**, and only what the task needs.
b) These never go into any AI tool: Social Security, bank and card numbers, passwords, sealed records, and anything covered by a protective order that doesn't allow it.
c) Think before you paste. A story without names can still tell the world who it's about.
## Check everything {#check}
a) **Open and read every case, statute and quotation before it leaves the office.** Check that it exists, that it says what we claim, and that it's still good law. A tool saying that it checked doesn't count.
b) Check every fact against the record, and every number twice.
c) Read it as if a first-week intern had written it: useful, quick, and sometimes completely wrong.
d) Look for what's missing, and for bias, above all when it's about people.
> Lawyers have been fined, reported and named in the news for skipping a).
## Clients {#clients}
[consent=ask] a) Before a client's confidential information goes into an AI tool, the client has signed our AI consent form. If they've said no, the file says so on its first page.
[consent=tell] a) Our engagement agreement tells clients which tools we use and what goes into them. A client can say no at any time, and then the file says so on its first page.
b) We bill for the time that we really spend, checking included. We don't bill for time that a tool saved, or for learning to use it.
c) If a client asks whether we used AI, we tell the truth.
## Courts {#courts}
a) {court=say:We tell the court whenever generative AI helped write a filing.}{court=rule:Before filing, look up the judge's and the court's rules on AI, and follow them.}
b) A lawyer who has read every word signs. Nobody signs for someone else.
c) If something false has been filed, tell {who} within the hour. We correct it the same day.
## What AI doesn't do here {#not}
It doesn't give legal advice to clients on its own, decide whether to take a case, decide whom to hire, record anyone without their consent, or pretend to be a person.
## Records {#records}
{log=yes:For each matter, note in the file which tool you used and for what. One line is enough.}{log=no:You don't need to log ordinary use. Do keep anything that a court's rule asks for.} What you type, and what comes back, is part of the file: a client can ask for it, and so can a court.
## If something goes wrong {#wrong}
Put the wrong thing into the wrong tool? Found an invented case in a draft? Tell {who} right away. **Nobody gets in trouble for telling. Hiding it is another matter.**
## Training, and keeping this up to date {#review}
Everyone gets an hour of training before using an approved tool, and again each year. {who} reviews this policy every six months.
+sign partner | {firm} | by
### I've read this, and I'll follow it
+sign person | Name:
`;
