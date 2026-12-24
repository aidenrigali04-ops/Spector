export default String.raw`
slug: litigation-hold
title: Litigation *hold* letter
name: Litigation hold letter
also: legal hold notice, preservation letter, spoliation letter, evidence preservation demand, document retention notice
use: Tells your own people, or the other side, to stop deleting anything that matters to a dispute.
kind: letter
area: litigation
when: You've been sued, you're about to sue, or a serious complaint makes a lawsuit likely.
when: You want the other side's camera footage, texts or logs to still exist when you ask for them.
not: You're answering a subpoena or a government investigation. Get a lawyer the same day.
sign: Someone your people will listen to, or your lawyer. Send it the day you expect a lawsuit, not the day it's filed.
state: Every court | expects this in some form. Losing evidence after you should have kept it can lose the case.
law: What a judge can do about lost electronic information | Fed. R. Civ. P. 37(e) | https://www.law.cornell.edu/rules/frcp/rule_37
law: Destroying records to block a federal investigation is a crime | 18 U.S.C. § 1519 | https://www.law.cornell.edu/uscode/text/18/1519
q: When does the duty start? | When a reasonable person would see a lawsuit coming. That's often a demand letter, an injury, or a firing that went badly, months before any complaint.
q: What gets lost most often? | Texts on personal phones, messages set to disappear, camera systems that record over themselves, and laptops wiped when someone leaves.
with: initial-disclosures, document-requests, discovery-letter, termination-notice
---
@ Who it's to and from
to? Who you're writing to | *own: Our own people | other: The other side
me: Your name and title | Renata Solis, General Counsel
org: Your company or firm | Coldstream Logistics, LLC
org_address: Address | 88 Terminal Way\nNewark, NJ 07114 | lines
date: Date | 2026-08-04 | date
who: Who it goes to | Dock supervisors, night crew, dispatch, accounting and IT
who_address: Their address, if it's the other side | 210 Water Street\nNew York, NY 10038 | lines
@ The dispute
about: What it's about | the July 18, 2026 freezer failure at the Newark warehouse and the fish delivered to Harborline Foods, Inc. on July 20 | long
from: Keep everything since | 2026-03-01 | date
@ What to keep
keep: What to keep | Freezer temperature logs and alarm records\nMaintenance and repair records for freezer 3\nDelivery tickets, photos and warehouse camera footage from July 17 to 21\nEvery message with or about Harborline\nThe storage contract, and all drafts of it | lines
names: People whose messages matter | Martin Webb, Tia Mercer, Omar Haddad and anyone on the night shift | long
device: The physical thing to keep as it is, if there is one | the failed compressor from freezer 3 | long
@ Questions
ask: Who to ask | Renata Solis, (555) 010-0148, rsolis@coldstream.example | long
---
{org}
{org_address}
{date}
{who}
[to=other] {who_address}
**{to=own:Do not delete anything about this}{to=other:Please preserve evidence}: {about}**
[to=own] Everyone,
[to=other] To whom it may concern:
[to=own] We expect a legal claim about {about}. The law says that we have to keep everything that could matter to it. **Starting now, please don't delete, change, throw away or replace any of it**, even if you'd normally do so and even if you think it makes us look bad.
[to=other] We expect a legal claim about {about}. The law requires you to keep everything that could matter to it, from today, **including what your systems would normally delete**. Please pass this letter to whoever runs your computers, phones and cameras.
### What to keep
Everything since {from} about this, and in particular:
- {keep}
That includes messages by or with {names}.
> Name the things and the people. "All relevant documents" tells a warehouse supervisor nothing.
### Where to look
- email, calendars, shared drives and paper files
- **texts and chat apps, on work phones and on personal ones**
- voicemail, photos, video and social media
- notes and questions typed into AI tools, and their answers
- logs, backups and anything a machine records by itself
### What to stop, today
- automatic deletion of email, chats, footage and backups
- messages set to disappear
- wiping, trading in or recycling anyone's phone or computer
[device?] - repairing, moving or scrapping {device}. Leave it exactly as it is, label it and lock it up.
> The physical thing is often the best evidence there is. Once it's been repaired, nobody can test it, and a judge may assume the worst.
[to=own] ### Please also
[to=own] - **don't write about this** in email or chat, and don't guess at who's to blame. Call instead.
[to=own] - don't talk about it with anyone outside the company, or contact the other side
[to=own] - don't collect or forward files yourself. We'll do that, so that dates and details stay intact.
[to=own] - tell us if you think something's already gone. That isn't trouble. Hiding it is.
[to=other] ### If it's lost
[to=other] If you lose or destroy any of this after getting this letter, we'll ask the court for every remedy Rule 37(e) of the Federal Rules of Civil Procedure and state law allow. That can include telling the jury to assume that what's missing would have hurt you.
[to=other] Please write back within 10 days to say what you've done to keep it, and tell us right away if something is already gone.
### How long
{to=own:This lasts until we tell you in writing that it's over, even if you change jobs or it goes quiet for a year.}{to=other:This lasts until the dispute is over.} Questions? {ask}.
{to=own:Thank you. This matters.}{to=other:This letter doesn't give up any right or claim.}
Sincerely,
+sign sender | {me}
[to=own] ### Please sign and return within 3 days
[to=own] I've read this, I'll follow it, and I've listed below any place where I keep something that matters, my own phone included.
[to=own] ____________________________________________
[to=own] +sign keeper | Employee's name:
`;
