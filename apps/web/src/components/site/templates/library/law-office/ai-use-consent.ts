export default String.raw`
slug: ai-use-consent
title: Consent to use *AI* on a matter
name: AI use consent
also: generative AI consent, client AI disclosure, law firm AI consent form, informed consent artificial intelligence, AI engagement letter clause
use: Tells a client which AI tools you use, what goes into them and who checks the work, and gets a real yes or no.
kind: contract
area: business
when: You'd like to put a client's confidential information into an AI tool.
not: You only use AI for things that hold nothing about a client, such as a blog post. You don't need consent for that.
sign: The client and a lawyer. Ask separately from the engagement agreement, and talk it through.
state: Bar associations | in California, Florida, New Jersey, Pennsylvania, Texas, the District of Columbia and elsewhere have given guidance. Read your own state's.
state: Some courts and judges | want you to say when AI helped write a filing.
law: A client's information stays confidential | Minn. R. Prof. Conduct 1.6 | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/1.6/
law: Explain enough for the client to decide | Minn. R. Prof. Conduct 1.4 | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/1.4/
law: You're responsible for a tool's work, as you are for an assistant's | Minn. R. Prof. Conduct 5.3 | https://www.revisor.mn.gov/court_rules/pr/subtype/cond/id/5.3/
q: Isn't a line in the engagement agreement enough? | Usually not. The American Bar Association's Formal Opinion 512, from July 2024, says that boilerplate consent isn't informed. Name the tool, the information and the risk.
q: Can I charge for the time AI saves? | You can charge for the time you really spend, checking included. You can't bill six hours for one, or for learning the tool.
with: firm-ai-policy, engagement-letter-hourly, conflict-waiver
---
@ The firm and the client
firm: Firm | Alder and Wren Law, PLLC
lawyer: Lawyer in charge | Miriam Alder
client: Client | Prairie Clay Studio, LLC
matter: Matter | the lease at 88 Harrison Street
date: Date | 2027-02-01 | date
@ The tool
tool: Tool, and who makes it | Spector, a workspace for law firms that uses AI models from outside companies | long
uses: What you'd use it for | Reading the lease and listing its deadlines and unusual terms\nLooking for cases, which a lawyer then reads\nWriting first drafts of letters and changes to the lease | lines
goes: What would go into it | the lease, your emails about it, and the names of the people involved | long
never: What would never go into it | bank account numbers, Social Security numbers, health information, or anything you've told us to keep to ourselves | long
safe: What the maker has promised in writing | It doesn't use your information to train AI.\nIt keeps your information apart from other firms'.\nIt deletes your information when we ask. | lines
@ The money
bill? How you bill for it | *less: Only the time a lawyer spends | flat: It's a flat fee, so nothing changes
cost: What the tool itself costs the client | nothing
@ The answer
says? The client's answer | *yes: Yes | names: Yes, but without names | no: No
---
# Consent to use AI on your matter
**{firm}** (**"we"**) would like to use an AI tool in our work for **{client}** (**"you"**) on {matter}. That's your decision, because the information is yours. This is dated {date}.
## What we'd use, and for what {#tool}
a) The tool is **{tool}**.
b) We'd use it for:
- {uses}
c) This would go into it: {goes}.
d) **This never will**: {never}.
> Be specific enough that a client could object to one line. That's what makes the consent informed.
## Who checks it {#check}
AI can be wrong and sound sure. It can leave things out, and it can make up a case that doesn't exist. **A lawyer reads and is responsible for everything that leaves our office.** We open and read every case we cite. We never let a tool decide what to advise you.
## Where your information goes {#where}
a) It leaves our own systems and is processed by the tool's maker, and by companies that work for it. The maker has promised us in writing:
- {safe}
b) No system is perfectly safe. A leak, a mistake or a court order could expose what's there. We think that the risk is about the same as with email and other online services that law firms use.
c) A few courts have asked whether using AI could weaken the confidentiality of what you tell us. We choose tools whose terms keep it private, and we think that it stays protected. Nobody can promise that.
> Read the maker's terms yourself before you sign this. If you can't find the promise about training, don't write it down here.
## What it saves, and what it costs {#money}
{bill=less:You pay for the time that a lawyer really spends, including the time spent checking. If the tool makes something faster, you pay less.}{bill=flat:You've agreed to a flat fee, so using the tool doesn't change what you pay.} What we charge you for the tool itself: {cost}.
## If you say no {#no}
We'll do the work without it, just as carefully. It may take longer. **We won't think less of you, and we won't stop being your lawyers.**
## Your answer {#answer}
[says=yes] **Yes.** You agree that we may use the tool as described above.
[says=names] **Yes, but not with names.** You agree, if we first take out names and anything else that would tell someone who you are.
[says=no] **No.** You don't want your information put into an AI tool.
You can change your answer at any time by writing to {lawyer}. If we'd like to use another tool, or use this one for something new, we'll ask again.
+sign client | {client} | by
+sign firm | {firm} | by
`;
