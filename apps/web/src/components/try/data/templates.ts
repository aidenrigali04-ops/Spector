import type { Clause, AgreementTemplate, Template } from "../types";

/** Documents a lawyer starts from. "Firm" ones are the sample firm's own. */
export const TEMPLATES: Template[] = [
  { id: "t-demand", name: "Demand letter", area: "Litigation", source: "Spector", about: "Says what went wrong, what you want and by when.", body: `# Demand letter

{{Date.Today}}

{{Other.Party}}

Re: {{Matter.Name}}

To whom it may concern:

We represent {{Client.Name}}. We write about the following.

## What happened

Set out the facts in order, with dates.

## What we ask

Please do the following within thirty days:

- The first thing you want
- The second, if there is one

If this isn’t resolved by then, our client will consider every remedy available. Please keep all records about this matter.

Sincerely,

{{Lawyer.Name}}` },
  { id: "t-motion", name: "Motion to dismiss", area: "Litigation", source: "Spector", about: "Caption, background, argument and relief.", body: `# Motion to dismiss

{{Matter.Name}}

{{Client.Name}}, through its attorneys, {{Firm.Name}}, asks the Court to dismiss the complaint for failure to state a claim.

## Background

Summarize what the complaint says. Cite it by paragraph.

## Argument

1. The first reason the claim fails
2. The second reason

## Relief

{{Client.Name}} asks the Court to dismiss the complaint.

{{Lawyer.Name}}
{{Firm.Name}}` },
  { id: "t-opposition", name: "Opposition brief", area: "Litigation", source: "Firm", about: "The firm’s order: introduction, facts, argument, relief.", body: `# Opposition to motion

{{Matter.Name}}

## Introduction

Three sentences: what happened, why the motion fails, what you ask for.

## Facts

Keep to what the record shows, with a cite for each fact.

## Argument

**First point.** Lead with the strongest.

**Second point.**

## Conclusion

The motion should be denied.

{{Lawyer.Name}}` },
  { id: "t-rogs", name: "Interrogatories", area: "Litigation", source: "Firm", about: "Eight questions that fit most contract cases.", body: `# First set of interrogatories

{{Matter.Name}}

Please answer each question in writing and under oath within thirty days.

1. Identify each person with knowledge of the facts in the complaint.
2. Describe each communication you had with {{Client.Name}} about the agreement.
3. State every reason you did not perform.
4. Identify each document that supports your answer to question 3.
5. State the amount you claim is owed, and how you worked it out.
6. Identify each expert you expect to call.
7. Identify each insurance policy that may cover this claim.
8. Describe the steps you took to keep relevant records.` },
  { id: "t-depo", name: "Deposition outline", area: "Litigation", source: "Firm", about: "Background, facts, documents and closing questions.", body: `# Deposition outline

{{Matter.Name}}

Witness:
Goal:

## Background

- Work history and training
- What they did to prepare

## The facts

- What they saw, and when
- Who else was there

## Documents

- Exhibits to show, in order

## Before you finish

- Anything they’d like to change
- Anyone else who would know` },
  { id: "t-memo", name: "Research memo", area: "Litigation", source: "Spector", about: "Question, short answer, facts and analysis.", body: `# Research memo

To:
From: {{Lawyer.Name}}
Re: {{Matter.Name}}

## Question

## Short answer

## Facts

## Analysis

## What’s still open` },
  { id: "t-lease", name: "Lease amendment", area: "Real estate", source: "Spector", about: "Changes named sections and keeps the rest.", body: `# First amendment to lease

This amendment is made on {{Date.Today}} between {{Other.Party}} (“Landlord”) and {{Client.Name}} (“Tenant”).

## 1. Term

The term is extended through a date you set here.

## 2. Rent

Monthly rent during the extended term is set out here.

## 3. Everything else

All other terms of the lease stay in effect.` },
  { id: "t-leasecomments", name: "Lease comments", area: "Real estate", source: "Firm", about: "A plain summary for a client of what to ask for.", body: `# Lease comments

For {{Client.Name}}

## What matters most

1. The first point, what the draft says and what to ask for
2. The second point

## Worth raising

- Smaller points

## Fine as written` },
  { id: "t-deposit", name: "Security deposit demand", area: "Real estate", source: "Firm", about: "Asks for a deposit or an itemized list.", body: `# Return of security deposit

{{Date.Today}}

{{Other.Party}}

Re: {{Client.Name}}

To whom it may concern:

We represent {{Client.Name}}, who has moved out. You still hold the security deposit.

Please return it in full within fourteen days, or send an itemized list of deductions with receipts.

{{Lawyer.Name}}` },
  { id: "t-diligence", name: "Diligence request list", area: "Corporate", source: "Firm", about: "What to ask a seller for, by subject.", body: `# Diligence request list

{{Matter.Name}}

## Company

- Articles, bylaws and amendments
- Minutes for the past five years

## Property

- Deeds, leases and title policies

## Contracts

- Every contract worth more than $25,000 a year
- Contracts that need consent to move to a new owner

## People

- Employees with pay, start date and benefits

## Tax and money

- Returns for the past three years
- Loans and liens` },
  { id: "t-consent", name: "Board consent", area: "Corporate", source: "Spector", about: "Resolutions a board adopts without a meeting.", body: `# Written consent of the board of directors

{{Client.Name}}

The directors adopt these resolutions by unanimous written consent.

**Resolved**, that the first action is approved.

**Resolved**, that the officers may sign any document and take any step needed to carry out these resolutions.` },
  { id: "t-bylaws", name: "Bylaws", area: "Corporate", source: "Spector", about: "Members, meetings, directors and officers.", body: `# Bylaws of {{Client.Name}}

## 1. Meetings

## 2. Voting and quorum

## 3. Directors

## 4. Officers

## 5. Changes to these bylaws` },
  { id: "t-closing", name: "Closing checklist", area: "Corporate", source: "Firm", about: "Before, at and after closing.", body: `# Closing checklist

{{Matter.Name}}

## Before closing

1. Consents
2. Payoff letters

## At closing

1. Signed agreement
2. Wire

## After closing

1. Notices
2. Recording` },
  { id: "t-separation", name: "Separation agreement", area: "Employment", source: "Spector", about: "Pay, release, references and time to consider.", body: `# Separation agreement

This agreement is between {{Other.Party}} (“Employer”) and {{Client.Name}} (“Employee”).

## 1. Separation pay

## 2. Release

Employee releases Employer from claims through the date Employee signs this agreement.

## 3. References

## 4. Time to consider

Employee has twenty-one days to consider this agreement and seven days after signing to revoke it.` },
  { id: "t-parenting", name: "Parenting plan", area: "Family", source: "Firm", about: "School weeks, summers, holidays and decisions.", body: `# Parenting plan

This plan is between {{Client.Name}} and {{Other.Party}}.

## School weeks

## Summers

## Holidays

## Decisions

Both parents decide together about school, health care and travel outside the country.

## Changes` },
  { id: "t-will", name: "Simple will", area: "Estates", source: "Spector", about: "Personal representative, gifts and the rest.", body: `# Last will and testament

I, {{Client.Name}}, make this my will and revoke all earlier wills.

## Personal representative

## Gifts

## The rest

I give everything else in equal shares to the people named here.` },
  { id: "t-inventory", name: "Estate inventory", area: "Estates", source: "Firm", about: "What the estate owns, with values.", body: `# Estate inventory

{{Client.Name}}

## Real estate

## Accounts

## Personal property

## Total` },
  { id: "t-clientupdate", name: "Client update", area: "Any", source: "Firm", about: "What happened, what’s next, what we need.", body: `# Where your matter stands

{{Date.Today}}

Dear {{Contact.Name}}:

## What happened

## What’s next

## What we need from you

{{Lawyer.Name}}` },
];

const both = [
  { key: "client", label: "Client" },
  { key: "firm", label: "Firm" },
];

/** The first six are Spector's own starters, shortened only where they name a field the sample doesn't use. */
export const AGREEMENT_TEMPLATES: AgreementTemplate[] = [
  { id: "a-engagement", name: "Engagement letter", category: "Engagement", source: "Spector", about: "Scope, fees, responsibilities and how the engagement ends.", roles: both, body: `# Engagement letter

{{Agreement.Date}}

Re: {{Matter.Name}}

Dear {{Contact.Name}}:

Thank you for choosing {{Firm.Name}}. This letter confirms the terms on which we will represent {{Client.Name}}.

## Scope of the engagement

We will represent you in {{Matter.Name}}. Our work covers {{Engagement.Scope}}. It does not cover any other matter unless we agree in writing.

## Fees and billing

{{Lawyer.Name}} will lead the matter. We bill for our time at our standard hourly rates, currently {{Fee.HourlyRate}} per hour for {{Lawyer.Name}}. We ask for a retainer of {{Fee.Retainer}}, held in our trust account and applied to our final invoice. We send invoices monthly, and each is due within 30 days.

## Your responsibilities

You agree to give us complete and accurate information, to cooperate with us and to pay our invoices on time.

## Ending the engagement

You may end our representation at any time. We may withdraw as the rules of professional conduct allow. Our representation ends when we finish the work described above.

Please sign below to confirm these terms.` },
  { id: "a-hourly", name: "Hourly fee agreement", category: "Fees", source: "Spector", about: "Rates by role, a retainer held in trust and monthly invoices.", roles: both, body: `# Hourly fee agreement

This agreement is made on {{Agreement.Date}} between {{Client.Name}} (“Client”) and {{Firm.Name}} (“Firm”) for {{Matter.Name}}.

## Rates

The Firm bills for time in tenths of an hour at these rates:

- Partners: {{Fee.PartnerRate}} per hour
- Associates: {{Fee.AssociateRate}} per hour
- Paralegals: {{Fee.ParalegalRate}} per hour

## Retainer

Client pays a retainer of {{Fee.Retainer}}. The Firm holds it in trust and applies it to the final invoice.

## Costs

Client pays costs the Firm incurs, such as filing fees, court reporters and expert fees, at what they cost the Firm.

## Invoices

The Firm sends an invoice each month. Each is due within 30 days.` },
  { id: "a-flat", name: "Flat fee agreement", category: "Fees", source: "Spector", about: "One fee for a defined piece of work.", roles: [both[0]!], body: `# Flat fee agreement

{{Client.Name}} (“Client”) engages {{Firm.Name}} (“Firm”) for {{Matter.Name}}.

## The work

The Firm will {{Engagement.Scope}}.

## The fee

The fee for this work is {{Fee.Flat}}, due when Client signs this agreement. The fee covers the work described above and nothing else. Work outside it is billed at the Firm’s hourly rates, after Client agrees in writing.

## When the fee is earned

The fee is earned as the work is done. If the engagement ends early, Client is refunded any part of the fee not yet earned.` },
  { id: "a-contingency", name: "Contingency fee agreement", category: "Fees", source: "Spector", about: "A percentage of what’s recovered, and how costs work.", roles: both, body: `# Contingency fee agreement

{{Client.Name}} (“Client”) retains {{Firm.Name}} (“Firm”) to pursue {{Matter.Name}}.

## The fee

The Firm’s fee is {{Fee.ContingencyPercent}} of any amount recovered, by settlement or judgment. If nothing is recovered, Client owes no fee.

## Costs

The Firm advances the case’s costs. They are repaid from any recovery before the fee is calculated. If nothing is recovered, Client does not repay them.

## Settlement

The Firm will not settle without Client’s consent.

## Closing statement

When the matter ends, the Firm gives Client a written statement showing the recovery, the fee, the costs and what Client receives.` },
  { id: "a-nda", name: "Mutual NDA", category: "Confidentiality", source: "Spector", about: "Both sides keep each other’s information private.", roles: [{ key: "client", label: "First party" }, { key: "other", label: "Second party" }], body: `# Mutual nondisclosure agreement

This agreement is made on {{Agreement.Date}} between {{Client.Name}} and {{Other.Party}}, each a “Party”.

## Confidential information

Each Party may share information with the other that is marked confidential or that a reasonable person would understand to be confidential.

## Obligations

Each Party will use the other’s confidential information only to {{Nda.Purpose}}, will protect it with reasonable care and will not disclose it to anyone without the other’s written consent.

## Exclusions

These obligations do not apply to information that is public, already known to the receiving Party, independently developed, or required to be disclosed by law.

## Term

This agreement lasts {{Nda.TermYears}} years from the date above.` },
  { id: "a-waiver", name: "Conflict waiver", category: "Conflicts", source: "Spector", about: "Discloses a conflict and records informed consent.", roles: [both[0]!], body: `# Conflict of interest disclosure and waiver

{{Agreement.Date}}

Dear {{Contact.Name}}:

{{Firm.Name}} has been asked to represent {{Client.Name}} in {{Matter.Name}}.

## The conflict

{{Terms.Conflict}}

## Why we believe we can still represent you

We believe we can represent you competently and diligently despite this conflict. Information from each client will be kept confidential.

## Your consent

You may consult another lawyer about this waiver. By signing, you confirm that you understand the conflict and consent to our representation.` },
  { id: "a-settlement", name: "Settlement agreement", category: "Other", source: "Firm", about: "Payment, release and dismissal.", roles: [{ key: "client", label: "Client" }, { key: "other", label: "Other side" }], body: `# Settlement agreement

This agreement is between {{Client.Name}} and {{Other.Party}}. It settles {{Matter.Name}}.

## Payment

{{Other.Party}} will pay {{Client.Name}} {{Terms.Amount}} within thirty days after both sides sign.

## Release

Once payment is made, each side releases the other from all claims about this dispute through the date of signing.

## Dismissal

Within five business days after payment, the parties will file a stipulation dismissing the case.

## No admission

This agreement isn’t an admission by either side.` },
  { id: "a-retainer", name: "Monthly counsel retainer", category: "Engagement", source: "Firm", about: "A fixed number of hours each month for a business.", roles: both, body: `# Monthly counsel retainer

{{Firm.Name}} will act as outside counsel to {{Client.Name}}, starting {{Agreement.Date}}.

## What’s included

Up to {{Terms.Hours}} hours each month of advice, contract review and calls.

## The fee

{{Fee.Monthly}} each month, due on the first. Hours that aren’t used don’t carry over.

## Extra work

Lawsuits, financings and filings are separate, and we’ll agree on a fee before we start.

## Ending it

Either side may end this with thirty days’ notice.` },
  { id: "a-closeout", name: "End of engagement letter", category: "Other", source: "Firm", about: "Closes a matter and returns the file.", roles: [both[0]!], body: `# Your matter is complete

{{Agreement.Date}}

Dear {{Contact.Name}}:

Our work on {{Matter.Name}} is done, and our representation has ended.

## Your file

We’ll keep your file for seven years. You can ask for a copy at any time.

## Money in trust

Anything left in trust after the final invoice will be returned to you within thirty days.

Please sign to confirm you’ve received this letter.` },
];

export const CLAUSES: Clause[] = [
  { id: "cl-cap", name: "Mutual cap on liability", category: "Liability", text: "Each party’s total liability under this agreement is limited to the fees paid in the twelve months before the claim." },
  { id: "cl-indirect", name: "No indirect damages", category: "Liability", text: "Neither party is liable for lost profits or other indirect damages, even if it knew they were possible." },
  { id: "cl-term", name: "End on notice", category: "Ending", text: "Either party may end this agreement by giving the other thirty days’ written notice." },
  { id: "cl-cure", name: "Notice and cure", category: "Ending", text: "A party in breach has thirty days after written notice to cure before the other may end this agreement." },
  { id: "cl-conf", name: "Confidentiality carve-outs", category: "Confidentiality", text: "Nothing in this agreement stops a person from speaking with their lawyer, their tax adviser, their spouse or a government agency." },
  { id: "cl-return", name: "Return of materials", category: "Confidentiality", text: "When this agreement ends, each party returns or destroys the other’s confidential information within thirty days." },
  { id: "cl-mediate", name: "Mediation first", category: "Disputes", text: "Before filing suit, the parties will try to settle any dispute in mediation. Each side pays half the mediator’s fee." },
  { id: "cl-law", name: "Governing law: Maine", category: "Disputes", text: "The laws of the State of Maine govern this agreement, without regard to its conflict of laws rules." },
  { id: "cl-scope", name: "Limited scope", category: "Scope", text: "Our work is limited to what this letter describes. Appeals, tax advice and collection are not included." },
  { id: "cl-evergreen", name: "Evergreen retainer", category: "Fees", text: "When the balance in trust falls below half of the retainer, Client will restore it within ten days." },
  { id: "cl-assign", name: "Assignment with consent", category: "General", text: "Neither party may assign this agreement without the other’s written consent, which will not be unreasonably withheld." },
  { id: "cl-entire", name: "Entire agreement", category: "General", text: "This is the whole agreement between the parties. It can be changed only in writing signed by both." },
];
