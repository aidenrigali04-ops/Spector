---
title: 25 AI Prompts for Lawyers: Contract Review, Drafting, and Case Research
searchTitle: 25 AI Prompts for Lawyers to Copy and Adapt
description: 25 AI prompts for lawyers to copy, covering contract review, drafting, case research, litigation and client work, with a formula for writing your own prompts safely.
keyword: ai prompts for lawyers
pillar: Legal AI
standfirst: Copy one, fill in the brackets, and check the answer. Each says what to look for in the reply.
date: 2026-12-23
updated: 2026-12-23
legal: no
---

These 25 AI prompts for lawyers cover the work that fills most weeks: reading contracts, drafting, research, litigation and client letters. Each is ready to copy, with brackets for your details. They work in any capable assistant. Good prompts share four parts: who the reader is, what document to use, what form the answer should take, and what to do when the answer isn't there. The last one prevents most invented results.

## Key takeaways

- **Attach the document.** A prompt about "a typical lease" gets a typical answer.
- **Ask for section numbers or quotations**, so every point can be checked in seconds.
- **Give it permission to say "not found".** Otherwise it tends to fill the gap.
- **One job per prompt.** Review first, redraft second.
- **Client facts belong only in an approved account.** Check before you paste.

## The formula

The makers of these tools give similar advice: [be clear, give context, show examples, and say what output you want](https://docs.claude.com/en/docs/build-with-claude/prompt-engineering/overview). For legal work it comes down to one sentence you can reuse:

> I represent [party]. Using only the attached [document], [do this task] for [reader]. Answer as [format]. Cite the section for each point. If the document doesn't answer something, say so.

Compare two versions of the same request.

| Weak | Strong |
| --- | --- |
| "Review this contract." | "I represent the buyer. List every clause in the attached agreement that lets the seller change price, delivery or terms on its own. Table: section, exact words, why it matters. If there are none, say so." |

The second takes 20 seconds longer to write and saves half an hour of reading generalities.

## Prompts for contract review

**1. First pass**

> I represent [party] in the attached [agreement]. List the ten provisions most likely to cost my client money or limit its options. Table: section, what it says in plain English, risk, suggested fix. Rank by severity.

**2. Missing terms**

> What would you expect in a [type of agreement] for a [party] that is absent from the attached draft? List each missing term and why it matters. Don't list terms that are present in different words; quote those instead.

**3. Defined terms**

> Check the attached draft's defined terms. List any term used but not defined, defined but not used, or defined twice. Give the section for each.

**4. Dates and notices**

> Extract every deadline, renewal, notice period and payment date in the attached agreement. Table: event, date or trigger, notice required, section. Flag any that depend on a date the document doesn't state.

**5. Against our standard**

> Compare the attached draft with our standard positions below. For each: match, partial or conflict, with the draft's exact words. [Paste your positions.]

**6. Liability in dollars**

> Explain the limitation of liability and indemnity sections together. If fees are $[amount] a year, what is the most each side could owe for (a) late delivery, (b) a data breach, (c) an infringement claim? Show the sections you relied on.

Check the sums in number 6 by hand. Arithmetic across two clauses is where these answers slip.

## Prompts for drafting

**7. A clause in three strengths**

> Draft a [type] clause governed by [state] law in three versions: favorable to [party], balanced, and the most they'd accept from the other side. Under 120 words each. Flag anything whose enforceability varies by state.

**8. From notes to terms**

> Turn these call notes into a term list for a [agreement]. Put anything the notes leave open in a separate list called "To confirm". Don't fill gaps. [Paste notes.]

**9. Plain English rewrite**

> Rewrite this clause in plain English without changing its legal effect. Then list every change that could arguably alter the meaning. [Paste clause.]

**10. Match our style**

> Here are two clauses from our own forms. Draft a [type] clause in the same style, numbering and level of detail. [Paste examples.]

**11. Consistency check**

> Read the attached draft as opposing counsel. Where do two sections conflict, or where could one be read two ways? Quote both passages.

**12. The cover note**

> Write a 120-word email to opposing counsel enclosing our markup. Mention the three substantive changes in sections [x, y, z], and say we're available this week. Friendly, no argument.

## Prompts for case research

Use a tool connected to a real legal database for these. A general assistant without one may give you cases that don't exist, and more than two thousand court decisions involving such errors are now [catalogued worldwide](https://www.damiencharlotin.com/hallucinations/).

**13. Frame the question**

> Here are my facts. State the legal question in one sentence, then list the sub-questions a court in [jurisdiction] would have to answer. Don't cite cases yet. [Facts.]

**14. Search plan**

> Suggest search terms, statutes to check and secondary sources for this question in [jurisdiction]. Include terms the other side would search for.

**15. Read one case closely**

> Using only the attached opinion: state the holding, the facts the court relied on, and any language limiting the holding. Quote with page numbers. Separate holding from dicta.

**16. Distinguish it**

> The attached case hurts my client. Compare its facts with mine in a table. Which differences did the court say mattered? Which are only differences I'd argue matter? [Facts.]

**17. Test my argument**

> You're the judge's clerk. Here's my argument section. What are the three weakest steps, and what question would you ask at the hearing about each? [Paste.]

**18. Citation list**

> List every citation in the attached brief with the proposition it's offered for and any quoted words. Don't judge whether they're correct.

Number 18 makes the list. Then you check every entry against the real source.

## Prompts for litigation

**19. Chronology**

> Build a chronology from the attached documents. Table: date, event, document and page. Mark dates the documents disagree on.

**20. Deposition outline**

> I'm deposing [witness, role]. Using the attached emails, draft an outline by topic. For each topic: goal, documents to use, open questions, then closed questions that pin down the answer.

**21. Complaint to answer**

> List each numbered allegation in the attached complaint. Table: number, factual claim in short form, whether it contains more than one claim, what I'd need to know to admit or deny it.

**22. Discovery gaps**

> Compare these requests with the attached responses. Which requests were not answered, answered in part, or met only with an objection? Quote the response.

## Prompts for clients and the practice

**23. Status update**

> Write a client update from these notes. Under 200 words, no legal terms, in this order: what happened, what it means, what's next, what we need from them. [Notes.]

**24. Explain a clause**

> Explain this clause to a small business owner in four sentences, with one example using their business, a [type]. End with the question they should ask me. [Clause.]

**25. Billing narrative**

> Turn these time notes into billing entries. One task each, starting with a verb, saying what was done and why. Don't add work or change the time. [Notes.]

That last instruction matters. An invented task on an invoice is a false statement to a client.

```next
In Spector, a chat started from a matter already has its facts and records behind it, so the prompt can be one sentence.
```

## Before you paste client information

Ask three things: is this account approved by the firm, do the terms bar training on what you enter, and does the client's agreement allow it? Our guide to [ChatGPT for lawyers](/blog/chatgpt-for-lawyers) explains how account types differ. If the answer to any is no, remove names and identifying facts, or don't use the tool for it.

## Checking the answer

1. **Pick two points and open the source.** If either is wrong, check everything.
2. **Search for what's missing.** Ask, "What did you leave out?" It often finds something.
3. **Read quotations against the original.** Near-quotes are common.
4. **Watch for confident agreement.** If you hint at an answer, you'll likely get it back.
5. **Save prompts that worked** in a shared document, with a note on what to check.

![A lease answer in Spector that says what it means, why, and what the reader may have missed](/site/shots/answer-lease.webp#1656x1000 "The shape worth asking for: the answer, the reasons with quotes, then what’s missing. The lease is a sample.")

## Frequently asked questions

### What is the best AI prompt for lawyers?

The one that names your client, attaches the document, asks for one task, sets the format, and tells the tool to say when something isn't there. The wording matters less than those five parts.

### Can I use these prompts in ChatGPT?

Yes, and in Claude, Copilot, Gemini or a legal assistant. Research prompts need a tool that can search real case law.

### Is prompt engineering worth learning for lawyers?

The basics are, and they take an hour. It's the same skill as giving a clear assignment to a junior colleague: context, task, format, and when to ask.

### How do I stop AI from making up cases?

Don't ask a general tool for authority from memory. Use one that searches a database, or give it the opinions, and check each citation yourself before filing.

### Should prompts be saved in the client file?

Sometimes. Prompts may show your thinking, and whether they're protected can be disputed. Follow the firm's policy, and write each one as if it might be read by someone else.

### How long should a prompt be?

Three to six sentences for most work. Add an example of the output you want before you add more instructions.

## Sources

1. [Prompt engineering overview, Anthropic](https://docs.claude.com/en/docs/build-with-claude/prompt-engineering/overview)
2. [Best practices for prompt engineering, OpenAI](https://help.openai.com/en/articles/6654000-best-practices-for-prompt-engineering-with-the-openai-api)
3. [AI Hallucination Cases database, Damien Charlotin](https://www.damiencharlotin.com/hallucinations/)
4. [ABA ethics opinion on generative AI, Business Law Today](https://businesslawtoday.org/2024/10/aba-ethics-opinion-generative-ai-offers-useful-framework/)
5. [Rule 11, Federal Rules of Civil Procedure, Cornell LII](https://www.law.cornell.edu/rules/frcp/rule_11)
6. [Rule 1.6, confidentiality of information, D.C. Bar](https://www.dcbar.org/for-lawyers/legal-ethics/rules-of-professional-conduct/client-lawyer-relationship/confidentiality-of-information)
