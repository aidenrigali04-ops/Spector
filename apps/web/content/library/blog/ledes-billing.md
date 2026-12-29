---
title: LEDES Billing 101: Understanding UTBMS Codes and Electronic Legal Invoicing
searchTitle: LEDES Billing 101: Formats, UTBMS Codes and Fixes
description: LEDES billing explained: what's inside a LEDES 1998B file, the UTBMS task, activity and expense codes, why invoices get rejected, and which software exports it.
keyword: ledes billing
pillar: Fees and billing
standfirst: A corporate client wants your invoice as a text file with codes. Here’s how to read one, and get it accepted.
date: 2026-12-23
updated: 2026-12-29
verified: 2026-12-23
legal: no
---

LEDES billing means sending a legal invoice as a structured data file, so the client's software can read each line. The usual version is LEDES 1998B: a plain text file with 24 fields per line, separated by the | character. Each time entry carries UTBMS codes saying what kind of work it was. Corporate legal departments and insurers ask for it because their systems check invoices against billing rules before a person looks.

## Key takeaways

- **LEDES is the file format. UTBMS is the set of codes inside it.** You usually need both.
- **1998B is still the common one**, with 24 fields that never change order.
- **Most rejections are clerical:** wrong matter number, an unapproved timekeeper, or a total that doesn't add up.
- **Code at the time of entry.** Guessing 200 codes on the last day of the month is how errors get in.
- **Ask for the client's guidelines before you bill the first hour**, along with a test upload.

## What LEDES is

The Legal Electronic Data Exchange Standard is kept by the [LEDES Oversight Committee](https://ledes.org/), a volunteer body of law firms, corporate legal departments and vendors. It began as an informal group in 1995. The committee now publishes several formats, along with standards for budgets, timekeepers and rates.

| Format | What it is | When you'll meet it |
| --- | --- | --- |
| [LEDES 1998B](https://ledes.org/ledes-98b-format/) | Text, 24 fields, one line per entry | Most US clients |
| LEDES 1998BI | 1998B with added fields for tax and currency | Clients outside the US |
| LEDES 2000 and later XML | Structured XML | Some large clients |
| [LEDES XML 2.2](https://ledes.org/ledes-xml-ebilling-ver-2-2/) | XML with support for tiered taxes, ratified in 2020 | Global programs |

The committee calls 1998B the most widely used ebilling standard in the US legal industry, and says it doesn't intend to change it. If a client says "send LEDES" with no version, they nearly always mean this one. Ask anyway.

## Inside a LEDES 1998B file

Open one in a text editor. The first line says LEDES1998B. The second lists the field names. Every line after that is one time entry, expense or adjustment, and each ends with a pair of square brackets.

The fields fall into four groups:

| Group | Fields |
| --- | --- |
| Invoice | Date, number, client ID, firm's matter ID, invoice total, billing start and end dates, description |
| Line item | Number, type (fee, expense or adjustment), units, adjustment, line total, date, unit cost, description |
| Codes | Task code, expense code, activity code |
| People and references | Timekeeper ID, name and classification, the firm's tax ID, the client's matter ID |

Two details cause trouble. Every line repeats the invoice details, so the invoice total appears on all of them and has to match the sum of the lines. And the | character can't appear in a description, since it would split the field.

## The UTBMS codes

The Uniform Task-Based Management System gives work a number. The [original litigation set](https://utbms.com/aba-litigation-codes/) dates from 1997 and has five phases and 29 tasks beneath them.

| Phase | Name | Examples |
| --- | --- | --- |
| L100 | Case assessment, development and administration | L110 fact investigation, L120 analysis and strategy, L160 settlement |
| L200 | Pre-trial pleadings and motions | L210 pleadings, L240 dispositive motions |
| L300 | Discovery | L310 written discovery, L330 depositions |
| L400 | Trial preparation and trial | L410 fact witnesses, L450 trial and hearing attendance |
| L500 | Appeal | L510 motions, L520 briefs |

**Activity codes** say how the time was spent. A102 is research, A103 is draft or revise, A104 is review or analyze, A106 is communicate with the client, and A109 is appear for or attend. The committee published a [revised activity set](https://utbms.com/loc-revised-activity-codes/) in 2013, and some clients use it.

**Expense codes** cover 24 kinds of cost in the [original set](https://utbms.com/aba-expense-codes/). E101 is copying, E106 online research, E110 out-of-town travel, E112 court fees and E115 deposition transcripts.

There are other sets for counseling, project work, bankruptcy, real estate, mergers, ediscovery and patents. The client chooses which one applies.

### One entry, coded

Suppose an associate spends 1.4 hours revising a brief for summary judgment. The task is L240, dispositive motions. The activity is A103, draft or revise. The description reads "Revise argument section II of brief in support of summary judgment". Units are 1.4, unit cost is the approved rate, and the line total is the two multiplied.

If the same associate also called the client for 0.3, that's a second entry: L240 again, activity A106. Combining them is block billing, which many guidelines prohibit.

## Why invoices are rejected

1. **The client's matter number is missing or wrong.** Copy it from the assignment letter and never retype it.
2. **The timekeeper isn't approved.** A new associate needs to be added on the client's system before billing.
3. **The rate is higher than the approved one.** Rate increases need acceptance first.
4. **The math doesn't match.** Rounding each line and rounding the total can differ by a cent, and a cent is enough.
5. **A code is missing or from the wrong set.**
6. **The entries are too old.** Many clients refuse time submitted after 60 or 90 days.
7. **A stray character.** A pipe or line break pasted into a description breaks the file.
8. **The invoice breaks a guideline**, such as more than one lawyer at a deposition.

The first seven are cheap to fix with a checklist. The last is a conversation, and it's better held before the work.

## Setting it up for a new client

1. Get the billing guidelines and the name of the ebilling system.
2. Ask which LEDES version and which code sets.
3. Submit your timekeepers and rates, and wait for approval.
4. Put the client's matter ID in your billing software.
5. Turn on required codes for that client's matters only, so nobody else has to fill them in.
6. Send a test invoice with one fee and one expense.
7. Bill monthly, on a fixed day.

## Which billing software exports LEDES

Support is common, and often starts at a middle plan. Prices are per user a month from vendors' pages in December 2026, at the yearly rate where a page lists one. Clio's page refuses automated visits, so its line comes from a [November 2026 review by Solo Practice University](https://solopracticeuniversity.com/coop/clio-manage/).

| Product | Where LEDES starts | Price |
| --- | --- | --- |
| Clio | Every plan | $49 |
| LeanLaw | Pro | $75 |
| CARET Legal | Every plan | $79 |
| PracticePanther | Business | $89 |
| Rocket Matter | Pro | $95 |
| CosmoLex | Core | $99 |
| MyCase | Pro | $100 |
| TimeSolv | Its standard plan | See its page |
| Spector | Its one plan, without task codes | $195 |

Spector makes a LEDES 1998B file from any finalized invoice, with time in tenths. There's no place to put UTBMS codes on a time entry yet, so if your client requires codes, choose one of the others. Our comparison of [law firm billing software](/blog/law-firm-billing-software) has the full table.

```next
If your clients take ordinary invoices, Spector turns approved time into a draft bill you can check and send as a PDF.
```

## Frequently asked questions

### What does LEDES stand for?

Legal Electronic Data Exchange Standard. It's the format that lets a law firm's billing system pass invoice data to a client's system without anyone retyping it.

### What is a UTBMS code?

A code from the Uniform Task-Based Management System that labels legal work. L330 means depositions, for instance. Clients use the codes to compare cost by phase across matters and firms.

### What is the difference between LEDES 1998B and LEDES XML?

1998B is a flat text file with 24 fixed fields. The XML versions are structured and hold more detail, including several taxes. US clients mostly ask for 1998B.

### Can I make a LEDES file in Excel?

You can, by filling 24 columns and exporting text separated by pipes. It works for one invoice in an emergency. Formatting changes to dates and leading zeros make it risky as a routine.

### Do small firms need LEDES billing?

Only if a client asks. Insurance defense and corporate work often require it. Individuals and small businesses never will.

### Does the client pay faster with LEDES?

Correct files move through review sooner, since the first check is automatic. A rejected one goes to the back of the line, so accuracy matters more than speed.

## Sources

1. [LEDES.org, LEDES Oversight Committee](https://ledes.org/)
2. [LEDES 98B Format, LEDES.org](https://ledes.org/ledes-98b-format/)
3. [LEDES XML Ebilling ver. 2.2, LEDES.org](https://ledes.org/ledes-xml-ebilling-ver-2-2/)
4. [ABA Litigation Codes, UTBMS.com](https://utbms.com/aba-litigation-codes/)
5. [LOC Revised Activity Codes, UTBMS.com](https://utbms.com/loc-revised-activity-codes/)
6. [ABA Expense Codes, UTBMS.com](https://utbms.com/aba-expense-codes/)
7. [Pricing, MyCase](https://www.mycase.com/pricing/)
8. [Pricing, PracticePanther](https://www.practicepanther.com/pricing/)
9. [Pricing, LeanLaw](https://leanlaw.co/pricing/)
10. [Pricing, CARET Legal](https://caretlegal.com/pricing/)
11. [Pricing, Rocket Matter](https://www.rocketmatter.com/pricing/)
12. [Pricing, CosmoLex](https://www.cosmolex.com/pricing/)
13. [Pricing, TimeSolv](https://www.timesolv.com/pricing/)
14. [Clio Manage review, Solo Practice University](https://solopracticeuniversity.com/coop/clio-manage/)
