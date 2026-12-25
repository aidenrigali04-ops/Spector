export default String.raw`
slug: ai-vendor-terms
title: Terms for buying an *AI* tool
name: AI vendor terms
also: AI addendum, AI vendor contract addendum, generative AI contract terms, AI procurement terms
use: Adds the promises a software contract usually leaves out when the software uses AI: your data, mistakes and who pays.
kind: contract
area: business
when: You're about to sign a vendor's contract and the product writes, predicts, scores or decides with AI.
when: A tool you already use adds AI features and new terms to go with them.
not: You need the whole contract. Start with the [saas-agreement], which has its own rule on training.
sign: The same people who sign the main contract, on the same day. Afterwards you've lost your best chance to ask.
state: Colorado | has a law on AI that makes important decisions about people, such as hiring, lending and housing. Check when its duties start and whether they reach you.
state: Illinois, New York City | have rules about using AI to screen applicants or judge employees.
law: A voluntary checklist for AI risk that many companies use | NIST, AI Risk Management Framework | https://www.nist.gov/itl/ai-risk-management-framework
law: Where U.S. copyright law stands on AI | U.S. Copyright Office, Copyright and Artificial Intelligence | https://www.copyright.gov/ai/
q: What if the vendor won't sign it? | Ask for the three that matter most: no training on your data, a promise to defend you if the output copies someone, and notice before the AI changes. Most serious vendors already offer these to customers who ask.
q: Who's to blame if the AI is wrong? | Unless the contract says otherwise, usually you, because you used the answer. That's why a person has to check it, and why the vendor should promise to fix what keeps going wrong.
with: saas-agreement, data-processing-agreement, ai-use-policy
---
@ Who
customer: Customer | Whitcomb County Credit Union
vendor: Vendor | Ledgerline AI, Inc.
main: Main contract | the subscription agreement of the same date | long
date: Start date | 2027-03-08 | date
@ The tool
tool: What the AI does | reads loan applications and drafts a summary for a loan officer | long
people? Does it help decide things about people? | *yes: Yes | no: No
error: Days to fix an error that keeps happening | 15 | number
change: Days' notice before the AI model changes | 30 | number
super: The most the Vendor owes for a data or copying claim | three times the yearly fees under the main contract | long
---
# AI vendor terms
These terms start on {date}. They are part of {main} between **{customer}** (the **"Customer"**) and **{vendor}** (the **"Vendor"**), and win if the two disagree.
## What this covers {#covers}
These terms cover every feature that uses artificial intelligence to {tool}, and any the Vendor adds later (the **"AI Features"**). What the Customer puts in is **"Input"**. What comes back is **"Output"**.
## The Customer's information {#data}
a) The Customer owns the Input. Between the parties, it owns the Output too, and may use it for anything lawful.
b) **The Vendor will not use Input or Output to train or improve any model, for itself or anyone else.** It will make its own suppliers promise the same, and name them if asked.
c) The Vendor will keep Input and Output only as long as it takes to provide the AI Features, or as long as the Customer chooses in its settings, and won't let people read them except to fix a problem the Customer reported or to stop abuse.
> If you get only one of these points into the contract, get this one.
## How well it works {#quality}
a) The Vendor will tell the Customer in writing which models it uses, what the AI Features are meant for, where they're known to do badly, and how they were tested.
b) Everyone knows that AI can be wrong. If the Customer reports the same kind of error more than once, the Vendor will fix it within {error} days, or the Customer may stop using the AI Features and pay less in proportion.
c) The Vendor will give {change} days' notice before it replaces a model or changes how the AI Features behave, and will let the Customer test the new version first.
## People stay in charge {#people}
a) The Customer will have a person check Output before relying on it for anything that matters.
b) The Vendor will show, next to the Output, that it was made by AI and, where it can, what it was based on.
[people=yes] c) Because the AI Features can affect decisions about people, the Vendor will test them for unfair differences between groups at least once a year and share the results, will give the Customer what it needs to explain a decision to the person it's about, and will help it answer a regulator.
[people=no] c) The Customer won't use the AI Features to decide who gets a job, a loan, a home, insurance or medical care unless the parties agree on extra terms for that.
> The law holds the company that makes the decision responsible, even when a vendor's tool did the scoring.
## If the output copies someone {#copies}
The Vendor will defend the Customer against a claim that the AI Features, their training or their Output infringe someone's copyright, trademark, patent, trade secret or privacy, and will pay what a court awards or a settlement costs. This doesn't apply if the Customer caused it by asking for a copy of a known work, by turning off a safety setting, or by changing the Output.
## Security {#security}
The Vendor will protect the AI Features against attacks made for AI, such as hidden instructions in a document meant to make the tool give away information. It will tell the Customer within 48 hours if Input or Output is exposed.
## The law {#law}
Each party will follow the laws on artificial intelligence that apply to it. If a new law makes the AI Features unlawful for the Customer to use, it may stop using them and get back the fees paid for the time left.
## Records {#records}
The Vendor will keep a record of when the AI Features were used and which model answered, for at least a year, and give it to the Customer if asked.
## What the Vendor can owe {#liability}
For claims under {#data}, {#copies} and {#security}, the most the Vendor owes is {super}. The limits in the main contract cover everything else.
> Vendors often offer a limit of a few months' fees. For data and copying claims, that's rarely enough.
## Turning it off {#off}
The Customer may turn the AI Features off at any time and keep using the rest of the product, at a price that no longer includes them.
+sign customer | {customer} | by
+sign vendor | {vendor} | by
`;
