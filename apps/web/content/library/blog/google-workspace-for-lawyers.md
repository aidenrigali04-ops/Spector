---
title: Is Google Workspace Ethical for Lawyers? ABA Compliance & Security Setup
searchTitle: Google Workspace for Lawyers: Ethics and Setup
description: Google Workspace for lawyers: whether it meets ethics rules, which plan to buy, 12 admin settings to change, Gemini and your data, and when Microsoft fits better.
keyword: google workspace for lawyers
secondary: google drive for lawyers
pillar: Running a firm
standfirst: Yes, on a paid plan with the right switches on. Here are the switches.
date: 2026-12-23
updated: 2026-12-23
verified: 2026-12-23
legal: yes
---

Google Workspace for lawyers is ethical to use if you take reasonable care to protect client information, which in practice means a paid business account, multi-factor sign-in, controlled sharing and a backup. Free Gmail doesn't meet that standard for client work. Neither the ABA nor any state bar certifies Google or anyone else. Most small firms should look at Business Standard at $14 a user, or Business Plus at $22 if they need Vault for retention and legal holds.

## Key takeaways

- **Paid, not free.** You need an admin console, a contract and a domain you own.
- **Business Plus is the first plan with Vault**, which keeps and searches email for a hold.
- **Put matters in shared drives**, so files belong to the firm and not to a person.
- **Gemini in Workspace:** Google says your data isn't used to train its models. Read the terms for your edition.
- **If your clients and courts send complex Word files all day, Microsoft 365 will be easier.**

## Is it ethical?

The question was asked early about web email and online storage, and bars answered that cloud services are acceptable with reasonable care. New York's [Opinion 842](https://nysba.org/ethics-opinion-842/) is typical. It asks lawyers to make sure that confidentiality is protected, and to keep up as technology and the law change.

So the product passes. The setup is what you'd have to defend. If a paralegal's personal phone holds the firm's Drive with no lock, it doesn't matter how secure Google's data centers are.

Two situations need more. For health information covered by HIPAA, you must [accept Google's business associate amendment](https://support.google.com/a/answer/3407054) first, and use only the services it covers. And some client guidelines or protective orders name approved systems. Follow those.

## Which plan should a law firm buy?

[Google's prices](https://workspace.google.com/pricing.html) in December 2026, per user per month with a yearly commitment:

| Plan | Price | Storage per person | For a law firm |
| --- | --- | --- | --- |
| Business Starter | $7 | 30 GB | Too little storage, and check for shared drive support |
| Business Standard | $14 | 2 TB | Good default for solos and small teams |
| Business Plus | $22 | 5 TB | Vault, eDiscovery and better device management |
| Enterprise | By quote | More | Data loss prevention, data regions |

New customers were offered half price for three months when we looked.

Why might a firm of three want Plus? Litigation holds. When you or a client must preserve email, Vault stops deletion and lets you search and export. Google's own [help page](https://support.google.com/vault/answer/2462365) is clear that Vault is for retention and discovery, and isn't a data archive or backup. If you never expect to need a hold, Standard and a separate backup will do.

## Set it up: 12 settings

Do these in the admin console, in this order.

**Access**

1. Enforce two-step verification for everyone, with security keys or an app for administrators.
2. Create a separate administrator account that nobody uses for email.
3. Turn off less secure apps and old mail protocols.
4. Require a screen lock on phones, and allow remote wipe of the work account.

**Sharing**

5. Set Drive's default link to "Restricted".
6. Warn or block when files are shared outside the firm.
7. Create one shared drive per practice group or large client, and give access through groups.
8. Restrict third-party app access, and approve apps one at a time.

**Email**

9. Set up SPF, DKIM and DMARC for your domain, so that others can't impersonate you.
10. Turn off automatic forwarding to outside addresses.
11. Turn on the advanced phishing and malware protections.

**Records**

12. Set retention in Vault if you have it, or write down how long mail is kept if you don't.

It takes about two hours. For everything around it, such as wire fraud and breach plans, see the [law firm cybersecurity checklist](/blog/law-firm-cybersecurity).

## Google Drive for client files

Using Google Drive for lawyers' work starts with one choice. "My Drive" belongs to a person, and when they leave, their files become a project. Shared drives belong to the firm, so use them from the first day.

A layout that works: one shared drive for active matters, one for closed matters with view-only access, one for firm forms, and one for administration that only partners can open. Inside active matters, use the same numbered folders each time. Our [cloud storage guide](/blog/cloud-storage-for-lawyers) has a set you can copy.

Know the limits. Drive doesn't understand matters, conflicts or deadlines. Search finds words, not "everything we've filed for Chen". At some point, active work belongs in a system that does.

## Google Docs and Word files

Docs opens and edits .docx files directly. For letters and simple agreements it's fine. Problems appear with automatic legal numbering, tables of authorities, complex footnotes, and long documents with section breaks.

Three rules keep you out of trouble:

- If a document started in Word, finish it in Word format.
- Before sending, download it and open it once in Word.
- Use suggestions in Docs for colleagues, and a real comparison for the other side.

## What about Gemini?

Gemini is included in the business plans, with more of it from Standard upward. Google's [Workspace security page](https://workspace.google.com/security/) states that customer data isn't used to train Gemini models and isn't reviewed by humans. That covers the Workspace version, not the consumer app on someone's personal account.

It's useful for drafting emails, summarizing threads and taking meeting notes. It isn't a legal research tool. The same checks apply as for any [generative AI](/blog/generative-ai-for-lawyers): read what it writes, and don't cite what it hasn't shown you.

```next
Keep Gmail for email, and let Spector hold the matter: documents in Word format, conflicts, deadlines and research in one place.
```

Spector doesn't sync live with Google Calendar today, so firms that use both should decide which calendar is official for deadlines.

## Google Workspace or Microsoft 365?

| If you... | Lean toward |
| --- | --- |
| Exchange heavily formatted Word drafts daily | Microsoft 365 |
| Rely on Word add-ins from legal vendors | Microsoft 365 |
| Work from several devices and dislike desktop software | Google |
| Have no IT help | Google, slightly |
| Already know one well | That one |

Switching costs more in lost habits than in fees. Unless something's broken, improving the setup you have beats moving.

## Frequently asked questions

### Can lawyers use Gmail for client communication?

Yes, with a paid Workspace account on the firm's own domain and proper security. For especially sensitive information, use a client portal, encryption or a phone call.

### Is Google Drive secure enough for a law firm?

It can be, when multi-factor sign-in is enforced, sharing is restricted, and devices are managed. Most leaks come from open links and stolen passwords, not from Google's servers.

### Is Google Workspace HIPAA compliant?

It can support compliance if you accept Google's business associate amendment and limit health information to covered services. Without the amendment, you mustn't store that information there.

### Does Google read my law firm's documents?

Google says it processes business customers' data to provide the service, doesn't use it for advertising, and doesn't train Gemini on it. Read the current terms and data processing amendment for your edition.

### Do I need Google Vault as a lawyer?

It helps if you have to place legal holds on email or produce it. It isn't a backup. Vault is included from Business Plus, and sold separately for some other editions.

### Does the ABA approve Google Workspace?

The ABA doesn't approve or certify products. It sets model ethics rules and issues opinions. The question is whether you've used reasonable care with the product you chose.

## Sources

1. [Google Workspace pricing, Google](https://workspace.google.com/pricing.html)
2. [Google Workspace security and data protection, Google](https://workspace.google.com/security/)
3. [What is Google Vault?, Google Help](https://support.google.com/vault/answer/2462365)
4. [HIPAA and Google Workspace, Google Help](https://support.google.com/a/answer/3407054)
5. [Privacy and security questions for administrators, Google Help](https://support.google.com/a/answer/60762)
6. [Ethics Opinion 842, online storage, New York State Bar Association](https://nysba.org/ethics-opinion-842/)
7. [Rule 1.6, confidentiality of information, D.C. Bar](https://www.dcbar.org/for-lawyers/legal-ethics/rules-of-professional-conduct/client-lawyer-relationship/confidentiality-of-information)
