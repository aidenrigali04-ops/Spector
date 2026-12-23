---
title: "How to Use AI for Contract Review: A Step-by-Step Workflow You Can Check"
searchTitle: "How to Use AI for Contract Review, Step by Step"
description: Learn how to use AI for contract review in seven steps, with prompts, a worked example, independent accuracy data, and the 2027 California rules for lawyers.
keyword: how to use ai for contract review
secondary: ai contract review workflow, ai contract review accuracy
pillar: Clauses and review
standfirst: AI reads all 20 pages with the same attention. Knowing which three of them matter is still your job.
date: 2026-12-23
updated: 2026-12-23
legal: yes
---

Here's how to use AI for contract review without trusting it blindly: tell it who you represent, ask narrow questions, make it quote the contract for every answer, check each quote, and decide the edits yourself. AI is good at finding and summarizing terms. It's weaker at judging and rewriting them. This guide gives you a seven-step workflow, the prompts, a worked example with a mistake in it, and the rules lawyers need to know.

## Key takeaways

- **Ask for quotes and section numbers.** An answer without them can't be checked.
- **AI finds terms better than it fixes them.** Independent tests show a clear gap.
- **Look for what's missing.** That's the hardest thing for a tool, and for people.
- **Confidential contracts need a tool with the right terms.** A free chatbot isn't one.
- **You own the result**, whether or not a tool helped.

## How accurate is it?

Most figures you'll see come from companies that sell the software. Two studies are worth knowing.

**The Vals report.** In February 2025, [Vals AI](https://www.vals.ai/vlair) tested four legal AI tools against a group of lawyers. Contract work appears in three of its seven tasks:

| Task | Lawyers | Best AI tool | Who did better |
| --- | --- | --- | --- |
| Answering questions about a document | 70.1% | 94.8% | AI, by a lot |
| Pulling out terms and data | 71.1% | 75.1% | AI, slightly |
| Redlining | 79.7% | 65.0% | Lawyers |

**The procurement study.** A [2024 paper](https://arxiv.org/html/2401.16212v1) compared language models with junior lawyers and outsourced reviewers on ten contracts, using senior lawyers' answers as the standard. The better models came close to the junior lawyers at saying *whether* there was an issue. Everybody did worse at pointing to the exact place, people included. The study is small, and was funded by a legal software company.

Tools have improved since both. But the pattern matches daily experience, and it tells you how to divide the work: **let AI find, and let people decide and rewrite.**

## Before you upload anything

Answer three questions first.

1. **May I?** Check the contract's own confidentiality clause, your client's instructions and your firm's policy.
2. **Where does it go?** Read the vendor's terms. You want no training on your data, limited access and a way to delete.
3. **Can it read the file?** A scanned PDF may be missing pages, tables or handwriting. Ask the tool how many pages it sees, and what the last section is called.

If the document has exhibits, upload them too. Many bad answers come from a price sheet that nobody attached.

## The seven steps

### Step 1. Give it the facts

A tool that doesn't know your side will give you a balanced summary, which isn't what you need.

> I represent the customer, a dental group with 40 staff. This is the vendor's standard form for scheduling software, at $48,000 a year for three years. We need it live by March. We care most about price increases, patient data and getting out if it doesn't work.

### Step 2. Get the map

Ask for the structure before the risk.

> List each section with a one-line description. Then list every document this contract refers to, and tell me which ones I haven't given you.

### Step 3. Ask narrow questions

"Review this contract" gets you an essay. One question at a time gets you something to check.

> What must we do to end this contract at the end of the first term? Quote the exact words and give the section number. If the contract doesn't say, tell me that it doesn't.

The last sentence matters. It gives the tool permission to say no.

### Step 4. Ask what's missing

> Here are the 12 points I check in every software contract: [list]. For each, say "present" with a quote, "partly" with a quote, or "not found".

Use your own list. Our [contract review checklist](/templates/contract-review-checklist) has 15 points to start from, and a [contract playbook](/templates/contract-playbook) adds your preferred position on each.

### Step 5. Check every quote

Open the contract beside the answers. For each one, confirm four things:

- [ ] The words are really there
- [ ] Nothing just before or after changes the meaning
- [ ] Defined terms mean what the answer assumes
- [ ] No other section overrides it ("Notwithstanding section 4...")

This is the step that people skip. It's also the only one that makes the rest safe.

### Step 6. Decide

Sort the findings yourself, because the tool doesn't know your client's appetite for risk.

| Rank | Meaning | Action |
| --- | --- | --- |
| Red | We won't sign with this | Change it |
| Amber | We'd like it better | Ask, and be ready to give way |
| Green | Normal | Leave it alone |

Five good changes beat thirty. The other side reads your restraint as well as your edits.

### Step 7. Write the edits

Ask for a first draft of each red item, and keep it short.

> Rewrite section 7.2 so that renewal price increases can't be more than 5% a year. Change as few words as possible. Keep the contract's defined terms.

Then edit it, put it in as a tracked change, and add a one-line reason. Our guide to [redlining a contract](/blog/how-to-redline-a-contract) covers that part.

![An answer about a lease in Spector: each risk is marked verified, with a link to the sentence it came from](/site/shots/answer-lease.webp#1656x1000 "An answer you can check: every point is matched to a quote from the lease. The lease is a sample.")

## One finding that looked right

This example is invented, but the mistake is a common type. A customer asks: "Can we cancel if the service is poor?"

**The tool's answer:** "Yes. Section 9.2 allows either party to terminate for material breach on 30 days' notice."

**The contract, section 9.2:** "Either party may terminate this Agreement for material breach if the breach is not cured within thirty (30) days of notice."

**And Exhibit B, section 4:** "Service credits are Customer's sole and exclusive remedy for any failure to meet the Service Levels."

The quote was accurate, and the answer was wrong. Under Exhibit B, the vendor will argue that bad uptime can't be a material breach at all. The customer gets a small credit, and stays locked in for three years.

What catches it? The third and fourth checks in step 5. Search for "sole", "exclusive", "notwithstanding" and "except" in every contract. Do it by hand.

## What to keep for yourself

- **Is this deal a good idea?** The tool only sees the paper.
- **How hard can we push?** That depends on the relationship, the deadline and who needs whom.
- **Is it enforceable here?** The law varies by state. Tools mix states up.
- **Unusual drafting.** A strange sentence usually has a story. Call and ask.
- **Anything over your own limit.** Choose an amount above which a senior lawyer reads the whole contract.

## The rules for lawyers in 2026 and 2027

**The base rule.** ABA Formal Opinion 512 applies the usual [duties](https://businesslawtoday.org/2024/10/aba-ethics-opinion-generative-ai-offers-useful-framework/): understand the tool, protect confidences, supervise the work and charge fairly.

**California.** Senate Bill 574 takes effect on **January 1, 2027**. As [WilmerHale](https://www.wilmerhale.com/en/insights/blogs/wilmerhale-privacy-and-cybersecurity-law/20261020-california-adopts-law-to-impose-new-guardrails-on-attorneys-and-arbitrators-use-of-ai) and [Freshfields](https://www.freshfields.com/en/our-thinking/blogs/a-fresh-take/sb-574-california-enacts-new-statutory-requirements-for-attorneys-and-arbitrato-102ob0t) describe it, a lawyer there:

- may not delegate the practice of law to generative AI;
- may not enter confidential, personally identifying or other nonpublic information unless access to the system is properly restricted; and
- must take reasonable steps to verify the output and correct errors.

For contract review, that means steps 1, 5 and 6 aren't just good habits. The State Bar's [2026 guidance](https://www.calbar.ca.gov/sites/default/files/portals/0/documents/ethics/Generative-AI-Practical-Guidance.pdf) adds that vendor marketing isn't enough, and that you should look at how a product collects, uses and stores what you enter.

**New York.** Guidelines adopted by the [state bar association](https://nysba.org/nysba-releases-in-depth-guidelines-to-advise-attorneys-on-ethical-use-of-ai/) in October 2026 say that lawyers may charge for time spent checking a tool's output, but not for learning to use it.

## Reviewing many contracts at once

Due diligence and renewals are where the time savings are real, because the questions repeat. Put one contract in each row, and one question in each column:

| Contract | Ends | Renews by itself? | Consent needed to assign? | Liability cap |
| --- | --- | --- | --- | --- |
| Alder Supply | June 30, 2027 | Yes, 60 days' notice (12.1) | Yes (15.3) | 12 months' fees (10.2) |
| Birch Media | Not found | No (8) | Silent | None found |

Check a sample first. Take ten contracts, answer the columns by hand and compare. If two or more answers in a column are wrong, rewrite that question before you run the rest. "Not found" is a finding, so read those contracts yourself.

```next
Build that table in Spector: one contract per row, one question per column, and a link in each cell to the passage it came from.
```

## Will it save time?

Usually, but not evenly. You'll save the most on first reads, summaries, long documents and repeated questions. You'll save little on a short agreement you've seen a hundred times. You may lose time if you ask vague questions and then read long answers.

Measure your own. For the next ten contracts, write down the minutes for reading, checking and editing. If checking takes longer than reading would have, the questions are too broad.

## Frequently asked questions

### Can AI review a contract?

Yes. It can find terms, summarize sections, compare a draft with your list and suggest wording. A person still has to check the answers and make the decisions.

### Is it safe to upload a contract to ChatGPT?

It depends on the plan, its terms, your duties and the contract. Consumer accounts are a poor choice for confidential documents. Use a business tool with restricted access and no training on your data.

### How accurate is AI contract review?

In the 2025 Vals study, the best tool scored 94.8% on questions about documents, and 65.0% on redlining, where lawyers scored 79.7%. Results vary by tool and task.

### Can AI replace a lawyer for contract review?

No. It doesn't know your business, your bargaining position or your state's law well enough to be relied on alone, and it can miss how two clauses work together.

### What should I ask AI when reviewing a contract?

Ask narrow questions about ending the contract, renewal, price changes, liability, indemnity, data and assignment. Always ask for the quote and the section number.

### Do lawyers have to tell clients that they used AI?

It depends on the state, the client's instructions and what's shared. Many engagement letters now mention it. Tell them when it affects the fee or uses their confidential information.

## Sources

1. [Vals Legal AI Report, Vals AI, February 2025](https://www.vals.ai/vlair)
2. [Better Call GPT: comparing large language models against lawyers, arXiv](https://arxiv.org/html/2401.16212v1)
3. [California's new guardrails on attorneys' use of AI, WilmerHale](https://www.wilmerhale.com/en/insights/blogs/wilmerhale-privacy-and-cybersecurity-law/20261020-california-adopts-law-to-impose-new-guardrails-on-attorneys-and-arbitrators-use-of-ai)
4. [SB 574: new statutory requirements, Freshfields](https://www.freshfields.com/en/our-thinking/blogs/a-fresh-take/sb-574-california-enacts-new-statutory-requirements-for-attorneys-and-arbitrato-102ob0t)
5. [Practical guidance on generative AI, State Bar of California, May 2026 (PDF)](https://www.calbar.ca.gov/sites/default/files/portals/0/documents/ethics/Generative-AI-Practical-Guidance.pdf)
6. [Guidelines on ethical use of AI, New York State Bar Association](https://nysba.org/nysba-releases-in-depth-guidelines-to-advise-attorneys-on-ethical-use-of-ai/)
7. [ABA ethics opinion on generative AI, Business Law Today](https://businesslawtoday.org/2024/10/aba-ethics-opinion-generative-ai-offers-useful-framework/)
