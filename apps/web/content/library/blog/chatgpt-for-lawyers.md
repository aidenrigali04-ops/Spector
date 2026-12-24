---
title: ChatGPT for Lawyers: Ethics, Confidentiality, and Safe Prompting Guidelines
searchTitle: ChatGPT for Lawyers: Ethics and Safe Prompting
description: ChatGPT for lawyers, done safely: what ABA Opinion 512 asks of you, what courts said in Heppner and Mata, which plan to use, and prompts that protect clients.
keyword: chatgpt for lawyers
secondary: chatgpt legal prompts
pillar: Legal AI
standfirst: What you may put in, what you must check on the way out, and ten prompts that keep client secrets out of it.
date: 2026-12-23
updated: 2026-12-23
legal: yes
---

ChatGPT for lawyers is safe for some work and dangerous for other work. Use it to outline, rewrite, summarize public material and prepare questions. Don't put client information in a consumer account, and don't file a citation it gave you until you've read the case. The ethics rules allow the tool and leave the responsibility with you.

## Key takeaways

- **ABA Formal Opinion 512 permits generative AI** and applies your existing duties to it: competence, confidentiality, candor, supervision and reasonable fees.
- **Consumer accounts are the problem.** In February 2026 a federal judge held that a defendant's chats with a public AI tool were neither privileged nor work product.
- **Informed consent isn't boilerplate.** The ABA says a line in an engagement letter isn't enough before you put client information in a tool that learns from it.
- **Fake citations are still being filed.** One public database listed 2,470 court decisions about invented AI content on December 21, 2026.
- **A safe prompt has no names in it**, asks for reasoning you can check, and never asks for authority you won't read.

## What the ethics rules say about ChatGPT

The American Bar Association addressed generative AI in Formal Opinion 512, issued July 29, 2024. It didn't create new duties. It walks through the ones lawyers already have.

| Duty | What it means when you use ChatGPT |
| --- | --- |
| Competence | Understand in general how the tool works and how it fails, and check its output in proportion to the risk |
| Confidentiality | Know where the text goes before you paste it; get informed consent before client information goes into a self-learning tool |
| Candor to the court | Read each authority and correct any mistake that gets through |
| Supervision | Give the firm a policy, and train the people who use the tool |
| Fees | Bill the time you spent, not the time the task used to take |

[Business Law Today's summary](https://businesslawtoday.org/2024/10/aba-ethics-opinion-generative-ai-offers-useful-framework/) covers the opinion in detail. States have added their own guidance, and some judges require you to disclose or certify AI use, so check your state bar and the judge's standing order as well.

**New for 2027.** In California, a statute now sits on top of the ethics rules. From January 1, a lawyer who uses a tool like ChatGPT on a court paper [has to tell the court](https://www.wilmerhale.com/en/insights/blogs/wilmerhale-privacy-and-cybersecurity-law/20261020-california-adopts-law-to-impose-new-guardrails-on-attorneys-and-arbitrators-use-of-ai), and private client details may go only into a system with restricted access. An ordinary personal account is hard to square with that. New York's bar association also adopted [detailed guidelines](https://nysba.org/nysba-releases-in-depth-guidelines-to-advise-attorneys-on-ethical-use-of-ai/) in October 2026.

## Is what you type into ChatGPT privileged?

Assume it isn't when the account is a consumer one. In *United States v. Heppner*, a defendant used a public AI service to work through his legal position, then claimed privilege over the chats. Judge Jed Rakoff of the Southern District of New York ruled in February 2026 that neither attorney-client privilege nor the work product doctrine protected them.

![First page of the memorandum in United States v. Heppner, stating that the defendant’s exchanges with a generative AI platform were not protected by privilege or work product](/site/blog/figures/heppner-opinion.webp#1236x930 "United States v. Heppner, No. 25 Cr. 503 (S.D.N.Y. Feb. 17, 2026), Document 27, page 1. From CourtListener.")

An AI tool isn't a lawyer, the court reasoned, and the service's terms gave the user no reason to expect confidentiality. The facts matter: the defendant acted on his own, not at counsel's direction, and on a consumer plan. The opinion doesn't settle what happens when a law firm uses an enterprise tool under a contract that promises confidentiality.

So tell clients too. A client who asks ChatGPT about their own case tonight may be writing an exhibit. A sentence in your engagement letter and another at the first meeting cost nothing.

## Which ChatGPT plan can a law firm use?

The plan decides what OpenAI may do with your text.

| Plan | Used to train models by default? | For client information |
| --- | --- | --- |
| Free, Plus and other personal plans | Yes, unless you turn it off in the settings | No |
| Business and Enterprise | No | Only after you review the contract, retention and access settings |
| API | No | Same review, plus whoever built the tool on it |

OpenAI sets this out in its page on [how your data is used](https://openai.com/policies/how-your-data-is-used-to-improve-model-performance/) and its [enterprise privacy commitments](https://openai.com/enterprise-privacy/). Turning training off in a personal account isn't the same as a confidentiality agreement. The text is still kept for a time, and it's still held by a company with no duty to your client.

## What to use ChatGPT for, and what to keep away from it

**Good uses.** Restructure a letter you wrote. Turn a published statute into a checklist to verify against the text. List questions for a deposition from a general description of the dispute. Explain an industry term. Write a plain-English version of a paragraph for a client. Argue the other side of your outline.

**Poor uses.** Legal research where you need real authority. Arithmetic on damages or deadlines. Anything about a jurisdiction's current law that you won't look up yourself. A summary of a document you haven't read and don't intend to.

**Off limits.** Client names and facts in a consumer account. Sealed or protected material, which a protective order may bar from any outside system. Anything you received by mistake.

## How to write a safe legal prompt

1. **Strip the facts.** Replace names with roles, and remove dates, amounts and places that would identify the matter.
2. **Give it the source.** Paste the public statute or your own draft, and tell it to use only that.
3. **Say what the output is for** and who will read it.
4. **Ask for doubt.** "List what you're unsure of" brings out problems that a finished paragraph hides.
5. **Forbid citations** unless you supplied them.
6. **Check it against the source**, then rewrite it in your own words.

### Ten prompts that keep client facts out

```clause 1. Tighten a draft
Edit the paragraph below for clarity and length. Keep every legal term and every defined term exactly as written. List each change and why you made it. Don't add facts, authorities or arguments.
```

```clause 2. Turn a statute into a checklist
Using only the statute text I paste, list each element a plaintiff must prove. Quote the words each element comes from. If the text is ambiguous, say so and stop.
```

```clause 3. Prepare a deposition
A supplier says a buyer rejected goods too late. I represent [the buyer / the supplier]. List 20 open questions for the other side's warehouse manager, grouped by topic. Don't assume any fact I haven't given you.
```

```clause 4. Test an argument
Here is the outline of my argument, without names. Write the three strongest responses an opposing lawyer would make, and the question a skeptical judge would ask about each. Don't cite cases.
```

```clause 5. Explain it to a client
Rewrite this paragraph for a business owner with no legal training. Keep every condition and exception. Mark any sentence where simpler words change the meaning.
```

```clause 6. Compare two clauses
Compare Clause A and Clause B below. For each difference, say which party it favors and why. Quote the words. Don't tell me which is market standard.
```

```clause 7. Find the gaps
This is a list of the headings in a services agreement. Which subjects would you expect to see that are missing? Give one sentence on why each matters.
```

```clause 8. Build a timeline
From the anonymized notes below, make a table of date, event and source line. Leave a cell blank when the notes don't say. Don't infer dates.
```

```clause 9. Draft an intake question list
List the questions a lawyer should ask a prospective client in a first call about an unpaid commission. Put the ones that affect a limitation period first.
```

```clause 10. Review for tone
Point out each sentence in this letter that a judge would find sarcastic, exaggerated or personal. Suggest a neutral version of each.
```

## The citation problem hasn't gone away

In *Mata v. Avianca*, two lawyers and their firm were ordered to pay $5,000 in June 2023 after filing a brief with cases ChatGPT had made up. The sanction followed from what came next: they stood by the cases when the court asked.

That was meant to be the warning. Researcher Damien Charlotin keeps a [public database](https://www.damiencharlotin.com/hallucinations/) of decisions that deal with invented AI content, and it had reached 2,470 entries when we looked.

![Damien Charlotin’s AI Hallucination Cases database, showing 2,470 cases identified and the newest entries from December 2026](/site/blog/figures/ai-hallucination-cases.webp#1440x878 "The AI Hallucination Cases database, last updated December 21, 2026. Captured December 23, 2026.")

A language model writes what is likely to come next, and a likely-looking citation is still only likely-looking. So check four things for every authority: that the case exists, that the citation leads to it, that it says what you say it says, and that it's still good law.

```next
Spector does the first pass: it looks up each case, compares each quotation word by word, and marks what a lawyer needs to look at. You still read the cases.
```

![A citation check that found one invented case and one misquoted opinion in a sample brief](/site/shots/cites.webp#1656x1000 "The same check done for you in Spector, on a sample brief.")

## A one-page policy for a small firm

- **Approved tools.** Name them, with the plan. Everything else is off for client work.
- **Client information.** None in a consumer account. In an approved tool, only what the task needs.
- **Consent.** Explain the tool, its risk and its benefit to the client before their information goes into one that learns from it, and note the conversation in the file.
- **Checking.** Whoever signs has read each authority. No exceptions for a short brief.
- **Billing.** Bill actual time. If you pass on the cost of a tool, tell the client first.
- **Court rules.** Look for a standing order on AI in each new case.

It's short enough that people will read it. Put it beside your [client onboarding checklist](/blog/legal-client-onboarding) so new matters start with the conversation about AI already had.

## Frequently asked questions

### Can lawyers use ChatGPT?

Yes. ABA Formal Opinion 512 accepts the use of generative AI, subject to the duties of competence, confidentiality, candor, supervision and reasonable fees. State bars and individual judges may add conditions.

### Is ChatGPT confidential for legal work?

Not on a personal plan. OpenAI may use that content to improve its models unless you opt out, and a federal court has held that a defendant's chats on a public AI service weren't privileged. Business plans have stronger terms that you still need to review.

### Do I have to tell my client that I used ChatGPT?

Sometimes. The ABA says you need informed consent before putting client information into a self-learning tool, and you should tell a client who asks, or when the use affects the fee or an important decision. Many firms now cover it at the start.

### Can I be sanctioned for a citation ChatGPT made up?

Yes. Courts have sanctioned lawyers for it since *Mata v. Avianca* in 2023. Not knowing that the tool could invent a case hasn't been accepted as an excuse.

### What are the best ChatGPT legal prompts?

The ones that give it a source and a limit. Paste the public text, tell the tool to use nothing else, ask it to quote the words it relied on, and ask what it's unsure of.

### Is there an AI tool made for lawyers instead?

There are several, from research services to all-in-one products. Look for answers that link to their source and written terms on confidentiality. Our guide to [Harvey AI pricing](/compare/harvey-ai-pricing) compares some with public prices.

## Sources

1. [ABA Ethics Opinion on Generative AI Offers Useful Framework, Business Law Today](https://businesslawtoday.org/2024/10/aba-ethics-opinion-generative-ai-offers-useful-framework/)
2. [United States v. Heppner, No. 25 Cr. 503, Document 27, CourtListener](https://storage.courtlistener.com/recap/gov.uscourts.nysd.652138/gov.uscourts.nysd.652138.27.0.pdf)
3. [Mata v. Avianca, Inc., No. 22-cv-1461, docket, CourtListener](https://www.courtlistener.com/docket/63107798/mata-v-avianca-inc/)
4. [AI Hallucination Cases, Damien Charlotin](https://www.damiencharlotin.com/hallucinations/)
5. [How your data is used to improve model performance, OpenAI](https://openai.com/policies/how-your-data-is-used-to-improve-model-performance/)
6. [Enterprise privacy, OpenAI](https://openai.com/enterprise-privacy/)
7. [California's guardrails on attorneys' use of AI, WilmerHale](https://www.wilmerhale.com/en/insights/blogs/wilmerhale-privacy-and-cybersecurity-law/20261020-california-adopts-law-to-impose-new-guardrails-on-attorneys-and-arbitrators-use-of-ai)
8. [Guidelines on ethical use of AI, New York State Bar Association](https://nysba.org/nysba-releases-in-depth-guidelines-to-advise-attorneys-on-ethical-use-of-ai/)
