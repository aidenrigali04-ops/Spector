# The article library

The plan is the owner's SEO blueprint (December 2026): 188 pages. **All 188 are written**: 180 articles and 8 other pages. The site's first post, `/blog/check-ai-citations-before-filing`, joined them, so there are 181 articles. Searches are the blueprint's monthly figures for the main phrase.

## What comes out, and when

The owner wants two articles a week, not all of them at once (Dec 23). `apps/web/src/components/site/blog/releases.ts` holds each article's day:

- **Seven are out from the first day**, one on each subject.
- **34 follow, one every Tuesday and one every Thursday**, from December 29, 2026 to April 22, 2027. The two in a week are about different subjects. Those that quote prices go early.
- **140 wait for an attorney** and have no day.

On the live site an article whose day hasn't come is "not found". It isn't on a list page, in the sitemap or offered as a download, and other pages name it without a link. It comes out at midnight in New York, with no deployment. On your computer and on previews everything shows; `SPECTOR_RELEASE_DAY=2027-02-16` shows the site as it will be that day. To change the order, swap two names in `releases.ts`; `releases.test.ts` checks the pace.

The list pages grow with it. `/compare`, `/clauses` and `/blog/templates` each open with their third article. The blog gets its search and its choice of subject at 12 articles, and `/blog#litigation` leads somewhere once three on that subject are out. Until then, nothing links to them.

An article is dated the day it comes out, whatever its file says. Leave the year out of its title (a test checks). **Before a week's articles come out, look at the prices in them** (`verified:`) and correct what changed.

## What an attorney reads first

- **140 articles.** `legal: yes` marks one that states law or offers a document to sign. Nothing on the page says it's waiting (the owner had the note taken off, Dec 23), and it never comes out by itself. When someone has read one, add `reviewedBy: Jane Roe, New York` and `reviewedAt: 2027-01-15` under `legal:` in its file, and give it the next free day at the end of `releases.ts`. **47 of the templates are also forms at `/legal-templates/<slug>`.** Both would answer a search for "lien waiver template", so before a guide gets its day, retitle its form ("Fill in a lien waiver online"), link the two and compare the documents; a test names the ones to settle. This lists what's left to read:

  `cd apps/web/content/library && grep -L "^reviewedBy:" $(grep -l "^legal: yes" */*.md)`

  Start with these 20. With their documents they run to about 45,000 words, and they hold 56% of the searches that are waiting:

  `/templates/letter-of-intent`, `/templates/offer-letter`, `/clauses/non-disparagement`, `/templates/independent-contractor-agreement`, `/clauses/severability`, `/templates/sublease-agreement`, `/templates/service-agreement`, `/templates/separation-agreement`, `/templates/legal-memo`, `/templates/demand-letter`, `/templates/construction-contract`, `/templates/affidavit`, `/templates/release-of-liability`, `/templates/privacy-policy`, `/templates/engagement-letter`, `/templates/employment-agreement`, `/templates/commercial-lease-agreement`, `/templates/client-intake-form`, `/templates/case-brief`, `/templates/board-minutes`.

  Law that changed lately, and where we cite it, is in [OPEN-ITEMS.md](OPEN-ITEMS.md) under "From S, Slice 12".

- **Two other pages:** the AI policy on `/ai-for-law-firms` (`src/components/site/ai/policy.ts`) and the table of duties on `/ai-for-lawyers`. They show without it.

## Adding an article

1. Research it. Prices come from the vendor's own page and carry the date (`verified:`). Law is read at its source.
2. Write `apps/web/content/library/<section>/<slug>.md`. Copy the shape of a finished one in the same section. The facts at the top are plain lines, so don't put quotation marks around them. A template also needs `documents/<slug>.md`; then run `node scripts/build-library-files.mjs <slug>` for the Word and PDF files.
3. Draw the cover: add a scene in `scripts/blog-covers/`, then run `node scripts/blog-covers/render.mjs <slug>`.
4. With the site running, take the share picture: `node scripts/build-library-og.mjs http://127.0.0.1:3230 <slug>`. Take it again whenever the title changes: the title is in the picture, and a test compares the two.
5. Give it a day in `src/components/site/blog/releases.ts`, unless it waits for an attorney.
6. `pnpm vitest run src/components/site` checks the length, search words, questions, sources, links, pictures, and overlap with every other article.

## How pages lead to each other

The first three look after themselves:

- **Read next** (`related.ts`) picks three: the two most alike, then one that few others lead to, on the page most like it. Every article has at least three others leading to it, besides its list page.
- **Under a template's document**, one line names the clauses in it that have a guide, and the section each is in (`clauses-in.ts`). A new clause guide needs a line there.
- **A subject has its own address**, such as `/blog#litigation`. The breadcrumb and "Everything on litigation" open it.
- **In the text**, link where a reader would want it, with the other page's main phrase as the words. A comparison of software also links to a buyer's guide.

## Rules that aren't in the tests

- **Say only what Spector does today.** Check each claim in `packages/brain/src/conversation/app-help.ts`, [the hand-off plan](phases/handoff.md) and the code on `main`. An earlier article isn't a source. When a feature ships or changes, search the library for it.
- The blueprint says to change titles that promise something we can't show: "20-page contract in 5 minutes", "bulletproof", "#1", "half the time", "high-converting", "25%", "70%", and the old FTC non-compete rule. Those are done.
- **Prices go stale.** 32 articles carry `verified:`. Recheck them each quarter.

## The other pages (8)

They live in `apps/web/src/components/site/ai/` and `src/components/site/tools/`; addresses, titles and guides are in `pages.ts` and `tools.ts`. Each opens on something a reader can use. The sample answers were written ahead of time, and `ai.test.ts` holds every quote to its document, as the product does. `pages.test.tsx` draws each page as it is on five days, from before the first article to the last, and fails on a link to an article that isn't out. After changing a hero, retake its share picture with `node scripts/build-site-og.mjs http://127.0.0.1:3230 <page>`.

| Address | Main phrase | Searches |
| --- | --- | ---: |
| `/` | legal ai | 9,900 |
| `/ai-for-lawyers` | ai for lawyers | 1,900 |
| `/features/ai-legal-assistant` | ai legal assistant | 1,900 |
| `/features/ai-contract-review` | ai contract review | 1,600 |
| `/ai-for-law-firms` | ai for law firms | 1,300 |
| `/features/ai-legal-document-review` | ai legal document review | 590 |
| `/tools/billable-hours-calculator` | billable hours calculator | 390 |
| `/features/ai-contract-drafting` | ai contract drafting | 260 |

## Guides (60)

| Address | Title | Main phrase | Searches | Attorney |
| --- | --- | --- | ---: | --- |
| `/blog/check-ai-citations-before-filing` | How to Check AI Citations Before You File: Lessons From Mata v. Avianca | how to check ai citations | not in the blueprint | No |
| `/blog/law-practice-management-software` | Best Law Practice Management Software for Small to Mid-Sized Firms | law practice management software | 4,400 | No |
| `/blog/contract-lifecycle-management-software` | Top Contract Lifecycle Management (CLM) Software: A Legal Ops Review | contract lifecycle management software | 2,400 | No |
| `/blog/matter-management-software` | Top Matter Management Software for Corporate Legal Teams & Law Firms | matter management software | 1,300 | No |
| `/blog/law-firm-billing-software` | Law Firm Billing Software: LEDES Invoicing, Time Tracking, & Trust Accounting | law firm billing software | 1,000 | No |
| `/blog/legal-crm` | Best Legal CRM Software: Comparing Top Options for Law Firms | legal crm | 1,000 | No |
| `/blog/confession-of-judgment` | Confession of Judgment Explained: Enforceability, State Bans, and Commercial Loans | confession of judgment | 880 | Needed |
| `/blog/unbundled-legal-services` | How to Offer Unbundled Legal Services Profitably (Without Malpractice Risks) | unbundled legal services | 880 | Needed |
| `/blog/how-to-redline-a-contract` | How to Redline a Contract: Attorney Etiquette, Best Practices, and AI Tools | how to redline a contract | 880 | No |
| `/blog/contract-repository` | Building a Central Contract Repository: Search, Tagging, & Renewal Alerts | contract repository | 880 | No |
| `/blog/attorney-retainer-fee` | Attorney Retainer Fees Explained: Trust Accounting, Agreements, and Best Practices | attorney retainer fee | 720 | Needed |
| `/blog/legal-intake-software` | Best Legal Intake Software for Law Firms (How to Automate Lead Capture) | legal intake software | 590 | No |
| `/blog/best-legal-ai` | Best Legal AI Tools: An Honest Comparison for Law Firms | best legal ai | 590 | No |
| `/blog/legal-workflow-automation` | Legal Workflow Automation: 7 Manual Tasks Law Firms Should Automate First | legal workflow automation | 590 | No |
| `/blog/chatgpt-for-lawyers` | ChatGPT for Lawyers: Ethics, Confidentiality, and Safe Prompting Guidelines | chatgpt for lawyers | 590 | Needed |
| `/blog/request-for-production-of-documents` | Drafting Requests for Production of Documents (RFP): Standard Definitions & Instructions | request for production of documents | 480 | Needed |
| `/blog/how-to-start-a-law-firm` | How to Start a Modern Law Firm: Tech Stack, Budget, & Ethics Checklist | how to start a law firm | 480 | Needed |
| `/blog/legal-document-automation` | Legal Document Automation 101: Streamlining Contracts, Retainers, and Briefs | legal document automation | 480 | No |
| `/blog/legal-calendaring-software` | Best Legal Calendaring Software: Court Rules, Deadlines, & Outlook/Google Sync | legal calendaring software | 480 | No |
| `/blog/attorney-lien` | Attorney Charging Liens and Retaining Liens: Enforceability and Ethical Limitations | attorney lien | 480 | Needed |
| `/blog/law-firm-kpis` | 12 Essential Law Firm KPIs Every Managing Partner Should Track | law firm kpis | 390 | No |
| `/blog/evergreen-retainer` | Evergreen Retainers Explained: How to Never Run Out of Client Funds on a Matter | evergreen retainer | 390 | Needed |
| `/blog/law-firm-cybersecurity` | Law Firm Cybersecurity Checklist: Protecting Client Data & Passing Bar Audits | law firm cybersecurity | 320 | Needed |
| `/blog/ledes-billing` | LEDES Billing 101: Understanding UTBMS Codes and Electronic Legal Invoicing | ledes billing | 320 | No |
| `/blog/law-firm-time-tracking-software` | Automated Time Tracking for Lawyers: Capture Billable Hours Without Manual Timers | law firm time tracking software | 260 | No |
| `/blog/virtual-receptionist-for-law-firms` | Virtual Receptionist vs. Automated Intake: How Law Firms Capture 24/7 Inquiries | virtual receptionist for law firms | 260 | No |
| `/blog/generative-ai-for-lawyers` | Generative AI for Lawyers: Where It Helps, Where It Fails, and How to Use It Safely | generative ai for lawyers | 260 | Needed |
| `/blog/virtual-law-firm` | How to Launch a Virtual Law Firm: Cloud Workspace, Remote Intake, & Trust Accounting | virtual law firm | 260 | Needed |
| `/blog/how-to-write-a-legal-brief` | How to Write a Persuasive Legal Brief: Formatting, Headings, and Authority Citations | how to write a legal brief | 260 | Needed |
| `/blog/legal-tech-ai` | Legal Tech AI: What Firms Are Actually Using | legal tech ai | 210 | No |
| `/blog/law-firm-succession-planning` | Law Firm Succession Planning Checklist: Selling or Transitioning an Active Practice | law firm succession planning | 210 | Needed |
| `/blog/attorney-client-relationship` | When Does an Attorney-Client Relationship Begin? The Legal Test & Disclaimers | attorney client relationship | 210 | Needed |
| `/blog/law-firm-client-intake` | How to Modernize Your Legal Client Intake: Reduce Drop-off & Save Hours | legal client intake | 170 | No |
| `/blog/law-firm-marketing-software` | Law Firm Marketing Software: Lead Capture, Automated Nurture, and Conversion | law firm marketing software | 140 | No |
| `/blog/voip-for-law-firms` | Best VoIP Phone Systems for Law Firms: Call Recording, Privilege, & Case Logging | voip for law firms | 140 | Needed |
| `/blog/hipaa-compliance-for-law-firms` | HIPAA Compliance for Law Firms: Are Attorneys Considered Business Associates? | hipaa compliance for law firms | 140 | Needed |
| `/blog/iolta-accounting` | IOLTA Trust Accounting Rules: How to Avoid State Bar Ethics Violations | iolta accounting | 110 | Needed |
| `/blog/legal-redlining` | The Modern Guide to Legal Redlining: Moving from Word Track Changes to AI | legal redlining | 110 | No |
| `/blog/how-to-draft-a-contract` | How to Draft a Contract from Scratch: Essential Clauses, Structure, & Checklist | how to draft a contract | 110 | Needed |
| `/blog/client-portal-for-law-firms` | Why Every Law Firm Needs a Secure Client Portal (And What Clients Expect) | client portal for law firms | 110 | No |
| `/blog/law-firm-credit-card-processing` | Law Firm Credit Card Processing: Operating vs. Trust Account Surcharge Rules | law firm credit card processing | 110 | Needed |
| `/blog/law-firm-profit-margin` | Average Law Firm Profit Margins: What They Really Mean and How to Raise Yours | law firm profit margin | 110 | No |
| `/blog/contract-drafting-ai` | Can AI Draft Legal Contracts? Accuracy, Risks, and Best Practices for Attorneys | contract drafting ai | 90 | No |
| `/blog/law-firm-onboarding` | Law Firm Associate & Staff Onboarding Checklist: Fast-Tracking Productivity | law firm onboarding | 90 | No |
| `/blog/trust-account-reconciliation` | Monthly Trust Account Reconciliation for Law Firms: 3-Way Audit Checklist | trust account reconciliation | 90 | Needed |
| `/blog/alternative-fee-arrangements` | Alternative Fee Arrangements (AFAs): Fixed Fees, Success Bonuses, & Phased Billing | alternative fee arrangements | 90 | Needed |
| `/blog/ai-prompts-for-lawyers` | 25 AI Prompts for Lawyers: Contract Review, Drafting, and Case Research | ai prompts for lawyers | 70 | No |
| `/blog/law-firm-realization-rate` | What is a Good Law Firm Realization Rate? (And How to Fix Leaked Time) | law firm realization rate | 70 | No |
| `/blog/lawyer-advertising-rules` | ABA Model Rule 7.1: Lawyer Advertising Rules, Testimonials, and Social Media Guidelines | lawyer advertising rules | 70 | Needed |
| `/blog/document-management-for-lawyers` | Document Management for Law Firms: Organizing Files, Versions, and Privileged Docs | document management for lawyers | 70 | No |
| `/blog/cloud-storage-for-lawyers` | Cloud Storage for Lawyers: Ethics, Security, and ABA Compliance Checklist | cloud storage for lawyers | 70 | Needed |
| `/blog/legal-document-comparison-software` | Legal Document Comparison: Beyond Word Track Changes (Side-by-Side Diffing) | legal document comparison software | 70 | No |
| `/blog/legal-client-onboarding` | Legal Client Onboarding Checklist: From First Call to Open Matter | legal client onboarding | 50 | Needed |
| `/blog/ai-for-small-law-firms` | The Small Law Firm's Guide to Legal AI: Leveling the Playing Field Without Big Tech Budgets | ai for small law firms | 40 | No |
| `/blog/law-firm-billing-guidelines` | Standard Law Firm Billing Guidelines: What Corporate In-House Teams Reject | law firm billing guidelines | 40 | No |
| `/blog/ai-tools-for-paralegals` | Top AI Tools for Paralegals: Automating Drafting, Summaries, and Redlining | ai tools for paralegals | 30 | No |
| `/blog/docusign-for-lawyers` | DocuSign for Lawyers vs. Dedicated Legal E-Signature Suites: What's Missing? | docusign for lawyers | 30 | No |
| `/blog/engagement-letter-automation` | How to Automate Engagement Letters & Fee Agreements (With E-Sign) | engagement letter automation | 20 | No |
| `/blog/google-workspace-for-lawyers` | Is Google Workspace Ethical for Lawyers? ABA Compliance & Security Setup | google workspace for lawyers | 20 | Needed |
| `/blog/how-to-use-ai-for-contract-review` | How to Use AI for Contract Review: A Step-by-Step Workflow You Can Check | how to use ai for contract review | 10 | Needed |

## Comparisons (9)

| Address | Title | Main phrase | Searches | Attorney |
| --- | --- | --- | ---: | --- |
| `/compare/harvey-ai-pricing` | Harvey AI Pricing Guide: How Much Does It Cost & Top Accessible Alternatives | harvey ai pricing | 390 | No |
| `/compare/operating-agreement-vs-bylaws` | Operating Agreement vs. Bylaws: Differences, Filing Requirements, and Governance | operating agreement vs bylaws | 170 | Needed |
| `/compare/clio-alternatives` | Top 7 Clio Alternatives for Law Firms: Comparing Pricing, Intake, & AI | clio alternatives | 110 | No |
| `/compare/harvey-ai-review` | Harvey AI Review: Features, Limitations, and Who It's Actually For | harvey ai review | 50 | No |
| `/compare/harvey-ai-alternatives` | Top 5 Harvey AI Alternatives for Law Firms | harvey ai alternatives | 50 | No |
| `/compare/mycase-alternatives` | Best MyCase Alternatives: Modern Law Practice Management with Built-in AI | mycase alternatives | 50 | No |
| `/compare/spellbook-ai-pricing` | Spellbook AI Pricing Breakdown: What Lawyers Need to Know | spellbook ai pricing | 50 | No |
| `/compare/engagement-letter-vs-retainer-agreement` | Engagement Letter vs. Retainer Agreement: Differences, Fee Clauses, and Bar Rules | engagement letter vs retainer agreement | 20 | Needed |
| `/compare/microsoft-365-vs-google-workspace-for-lawyers` | Microsoft 365 vs. Google Workspace for Law Firms: Security, Redlining, & Legal Tech Fit | microsoft 365 vs google workspace for lawyers | few | No |

## Clauses (6)

| Address | Title | Main phrase | Searches | Attorney |
| --- | --- | --- | ---: | --- |
| `/clauses/non-disparagement` | Non-Disparagement Clauses: Scope, Exceptions, & Drafting Pitfalls | non disparagement clause | 2,900 | Needed |
| `/clauses/severability` | Severability Clause Explained: Enforceability, Standard Phrasing, & Red Flags | severability clause | 2,400 | Needed |
| `/clauses/limitation-of-liability` | Limitation of Liability Clauses: Cap Types, Carve-Outs, and Risk Review | limitation of liability clause | 880 | Needed |
| `/clauses/integration` | Integration Clauses (Merger Clauses): Why Boilerplate Matters in Litigation | integration clause | 720 | Needed |
| `/clauses/liquidated-damages` | Liquidated Damages Clauses: Enforceability Rules & Penalty Doctrines | liquidated damages clause | 590 | Needed |
| `/clauses/confidentiality` | Drafting a Strong Confidentiality Clause: Key Elements & Common Exceptions | confidentiality clause | 390 | Needed |

## Templates (106)

| Address | Title | Main phrase | Searches | Attorney |
| --- | --- | --- | ---: | --- |
| `/templates/letter-of-intent` | Letter of Intent (LOI) Template: Binding vs. Non-Binding Clauses & Term Sheet Checklist | letter of intent template | 4,400 | Needed |
| `/templates/offer-letter` | Executive & Employee Offer Letter Template: At-Will Disclaimers & Contingencies | offer letter template | 3,600 | Needed |
| `/templates/independent-contractor-agreement` | Independent Contractor Agreement Template & Drafting Checklist | independent contractor agreement template | 2,400 | Needed |
| `/templates/sublease-agreement` | Commercial Sublease Agreement Template: Landlord Consent & Indemnity | sublease agreement template | 1,900 | Needed |
| `/templates/legal-memo` | How to Write a Legal Memorandum: Structure, IRAC Method, and Free Template | legal memo template | 1,600 | Needed |
| `/templates/separation-agreement` | Employee Separation Agreement Template: General Release, Severance, & Non-Disparagement | separation agreement template | 1,600 | Needed |
| `/templates/demand-letter` | Formal Demand Letter Template: Structure, Language, and Legal Standards | demand letter template | 1,600 | Needed |
| `/templates/affidavit` | General Affidavit Template: Sworn Statement Formatting & Jurat Language | affidavit template | 1,600 | Needed |
| `/templates/construction-contract` | General Contractor & Construction Contract Template: Scope, Retainage, & Delay Penalties | construction contract template | 1,600 | Needed |
| `/templates/service-agreement` | Master Services Agreement Template: Standard Clauses & Scope of Work | service agreement template | 1,600 | Needed |
| `/templates/release-of-liability` | Release of Liability & Waiver Template: Essential Enforceability Protections | release of liability template | 1,300 | Needed |
| `/templates/case-brief` | Case Brief Template: How to Brief Legal Cases Faster (With and Without AI) | case brief template | 1,300 | Needed |
| `/templates/client-intake-form` | Client Intake Form Templates for Law Firms (How to Digitize Client Intake) | client intake form | 1,300 | Needed |
| `/templates/privacy-policy` | GDPR & CCPA Privacy Policy Template for Tech Companies | privacy policy template | 1,300 | Needed |
| `/templates/board-minutes` | Corporate Board Minutes Template: Quorum, Resolutions, and Fiduciary Duty Records | board minutes template | 1,300 | Needed |
| `/templates/employment-agreement` | Executive Employment Agreement Template: Compensation, Equity, & Restrictive Covenants | employment agreement template | 1,300 | Needed |
| `/templates/commercial-lease-agreement` | Commercial Lease Agreement Template: Key Terms Tenants & Landlords Miss | commercial lease agreement template | 1,300 | Needed |
| `/templates/engagement-letter` | How to Draft a Clear Attorney Engagement Letter (With Free Sample) | engagement letter | 1,300 | Needed |
| `/templates/durable-power-of-attorney` | Durable Financial Power of Attorney Template: Incapacity Clauses & Agent Powers | durable power of attorney template | 1,000 | Needed |
| `/templates/property-management-agreement` | Property Management Agreement Template: Leasing Authority, Fees, and Indemnity | property management agreement template | 1,000 | Needed |
| `/templates/consulting-agreement` | Standard Consulting Agreement Template: IP Assignment & Retainer Rules | consulting agreement template | 880 | Needed |
| `/templates/subcontractor-agreement` | Subcontractor Agreement Template: Indemnity, Payment Terms, & Scope | subcontractor agreement template | 880 | Needed |
| `/templates/corporate-resolution` | Corporate Resolution Template: Authorizing Banking, Contracts, & Officer Powers | corporate resolution template | 720 | Needed |
| `/templates/motion-for-summary-judgment` | Motion for Summary Judgment Template: Undisputed Facts & Legal Argument Structure | motion for summary judgment template | 590 | Needed |
| `/templates/motion-to-dismiss` | Motion to Dismiss Template (FRCP Rule 12(b)(6)): Standard of Review & Argument Structure | motion to dismiss template | 590 | Needed |
| `/templates/bylaws` | Corporate Bylaws Template: Shareholder Meetings, Voting Rights, & Director Rules | bylaws template | 590 | Needed |
| `/templates/cease-and-desist` | Cease and Desist Letter Template: Trademark, Copyright, & Harassment | cease and desist template | 480 | Needed |
| `/templates/equipment-lease-agreement` | Commercial Equipment Lease Agreement Template: Maintenance, Insurance, & Buyout | equipment lease agreement template | 480 | Needed |
| `/templates/shareholders-agreement` | Shareholders Agreement Template: Drag-Along, Tag-Along, and Buy-Sell Provisions | shareholders agreement template | 480 | Needed |
| `/templates/intercreditor-agreement` | Intercreditor Agreement Template: Senior vs. Subordinated Debt Lien Priorities | intercreditor agreement | 480 | Needed |
| `/templates/revocable-living-trust` | Revocable Living Trust Template: Funding, Trustee Duties, and Pour-Over Wills | revocable living trust template | 480 | Needed |
| `/templates/influencer-contract` | Influencer Brand Ambassador Agreement Template: FTC Disclosures, Deliverables, & IP | influencer contract template | 480 | Needed |
| `/templates/codicil-to-will` | Codicil to Will Template: How to Amend a Last Will and Testament Validly | codicil to will template | 390 | Needed |
| `/templates/asset-purchase-agreement` | Asset Purchase Agreement (APA) Template: Assumed Liabilities & Bill of Sale Carveouts | asset purchase agreement template | 390 | Needed |
| `/templates/term-sheet` | Venture Capital Term Sheet Template: Liquidation Preferences, Dilution, & Governance | term sheet template | 390 | Needed |
| `/templates/non-compete-agreement` | Non-Compete Agreement Template: State Limits and What Replaced the FTC Rule | non compete agreement template | 390 | Needed |
| `/templates/vendor-agreement` | Standard Vendor Agreement Template: SOW, SLA, and Indemnification Terms | vendor agreement template | 390 | Needed |
| `/templates/contract-amendment` | Contract Amendment Template: How to Modify an Existing Agreement Without Invalidation | contract amendment template | 390 | Needed |
| `/templates/contract-review-checklist` | The 15-Point Commercial Contract Review Checklist for In-House Counsel | contract review checklist | 390 | Needed |
| `/templates/joint-defense-agreement` | Joint Defense Agreement (JDA) Template: Common Interest Privilege & Waivers | joint defense agreement | 320 | Needed |
| `/templates/lien-waiver` | Construction Lien Waiver Template: Protecting Owners & Contractors Against Liens | lien waiver template | 320 | Needed |
| `/templates/sponsorship-agreement` | Corporate Sponsorship Agreement Template: Exclusivity, IP Usage, & Cancellation Rights | sponsorship agreement template | 320 | Needed |
| `/templates/business-associate-agreement` | HIPAA Business Associate Agreement (BAA) Template: Mandatory Provisions & Breach Notice | business associate agreement template | 320 | Needed |
| `/templates/intellectual-property-assignment-agreement` | IP Assignment Agreement Template: Work-for-Hire Rules & Patent Carve-Outs | intellectual property assignment agreement | 260 | Needed |
| `/templates/llc-resolution` | LLC Member & Manager Resolution Template (With Free Downloadable Sample) | llc resolution template | 260 | Needed |
| `/templates/litigation-hold-letter` | Litigation Hold Letter Template: How to Preserve ESI & Prevent Spoliation Claims | litigation hold letter | 260 | Needed |
| `/templates/warranty-deed` | General vs. Special Warranty Deed Template: Covenants of Title & Grantee Language | warranty deed template | 260 | Needed |
| `/templates/distribution-agreement` | Exclusive Distribution Agreement Template: Territory, Quotas, & Termination | distribution agreement template | 260 | Needed |
| `/templates/trademark-assignment-agreement` | Trademark Assignment Agreement Template: Goodwill Transfer & USPTO Requirements | trademark assignment agreement | 260 | Needed |
| `/templates/software-license-agreement` | Software License Agreement (EULA) Template: Seat Limits, Warranty, & IP Rights | software license agreement template | 260 | Needed |
| `/templates/data-processing-agreement` | Data Processing Agreement (DPA) Template: Standard Contractual Clauses (SCCs) | data processing agreement template | 210 | Needed |
| `/templates/stock-purchase-agreement` | Stock Purchase Agreement (SPA) Template: Reps & Warranties, Escrow, and Indemnity | stock purchase agreement template | 210 | Needed |
| `/templates/saas-agreement` | SaaS Master Subscription Agreement (MSA) Template: SLA, Uptime, & IP Carveouts | saas agreement template | 210 | Needed |
| `/templates/declaration-under-penalty-of-perjury` | Declaration Under Penalty of Perjury Template: 28 U.S.C. § 1746 Formatting Rules | declaration under penalty of perjury | 170 | Needed |
| `/templates/indemnity-agreement` | Hold Harmless & Indemnity Agreement Template: Unilateral vs. Mutual Protections | indemnity agreement template | 170 | Needed |
| `/templates/addendum` | Contract Addendum Template: Proper Numbering, Incorporation, and Execution | addendum template | 170 | Needed |
| `/templates/eula` | End User License Agreement (EULA) Template: Protecting Proprietary Software | eula template | 170 | Needed |
| `/templates/medical-records-release-form` | HIPAA Compliant Medical Records Release Form Template for Personal Injury Cases | medical records release form template | 140 | Needed |
| `/templates/letter-of-representation` | Letter of Representation Template: Formal Notice of Appearance to Insurers & Opposing Counsel | letter of representation template | 140 | Needed |
| `/templates/legal-due-diligence-checklist` | M&A Legal Due Diligence Checklist: Document Requests for In-House & Outside Counsel | legal due diligence checklist | 140 | Needed |
| `/templates/proposed-order` | Proposed Order Template for Federal and State Courts: Caption & Ruling Language | proposed order template | 110 | Needed |
| `/templates/remote-work-agreement` | Remote Work Policy & Telecommuting Agreement Template for Employers | remote work agreement template | 110 | Needed |
| `/templates/nda-for-software-development` | NDA for Software Development: IP Ownership, Source Code Secrecy, & Non-Solicit | nda for software development | 110 | Needed |
| `/templates/escrow-agreement` | Commercial Escrow Agreement Template: Release Conditions & Escrow Agent Duties | escrow agreement template | 110 | Needed |
| `/templates/reseller-agreement` | SaaS & Hardware Reseller Agreement Template: Margins, Support, and IP Licensing | reseller agreement template | 110 | Needed |
| `/templates/notice-of-deposition` | Notice of Deposition Template (FRCP Rule 30(b)(6)): Corporate Representative Topics | notice of deposition template | 110 | Needed |
| `/templates/internship-agreement` | Unpaid vs. Paid Internship Agreement Template: FLSA Primary Beneficiary Test | internship agreement template | 110 | Needed |
| `/templates/law-firm-business-plan` | Law Firm Business Plan Template: Financial Projections, Overhead, & Client Acquisition | law firm business plan template | 110 | Needed |
| `/templates/subordination-agreement` | Debt & Lien Subordination Agreement Template: Standstill Periods & Priority Rights | subordination agreement template | 90 | Needed |
| `/templates/notice-of-appearance` | Notice of Appearance Template: Federal and State Court Pleading Formats | notice of appearance template | 90 | Needed |
| `/templates/convertible-note` | Convertible Promissory Note Template: Interest Accrual, Maturity, & Qualified Financing | convertible note template | 90 | Needed |
| `/templates/safe-agreement` | Y Combinator SAFE Agreement Template Explained: Valuation Caps & Discount Rules | safe agreement template | 90 | Needed |
| `/templates/closing-statement` | Real Estate Closing Statement Template: Escrow Accounting, Prorations, and Debits | closing statement template | 90 | Needed |
| `/templates/deposition-summary` | Deposition Summary Template: Page-Line Format & AI-Assisted Summarization | deposition summary template | 90 | Needed |
| `/templates/work-made-for-hire-agreement` | Work Made for Hire Agreement Template: Section 101 Copyright Assignment Carveouts | work made for hire agreement template | 90 | Needed |
| `/templates/contract-playbook` | How to Create a Contract Negotiation Playbook (With Free Legal Ops Template) | contract playbook template | 90 | Needed |
| `/templates/due-diligence-questionnaire` | Legal Due Diligence Questionnaire (DDQ) Template for Corporate Acquisitions | due diligence questionnaire template | 90 | Needed |
| `/templates/security-agreement` | UCC Security Agreement Template: Perfecting Security Interests Under Article 9 | security agreement template | 90 | Needed |
| `/templates/closing-binder` | How to Assemble a Digital Closing Binder: Indexing, Executed Copies, & Exhibits | closing binder | 90 | Needed |
| `/templates/law-firm-partnership-agreement` | Law Firm Partnership Agreement Template: Equity Distribution & Partner Departures | law firm partnership agreement | 70 | Needed |
| `/templates/legal-fee-agreement` | Drafting an Ethical Legal Fee Agreement: Clear Hourly, Retainer, and Contingency Terms | legal fee agreement | 70 | Needed |
| `/templates/retainer-invoice` | Retainer Invoice Template for Law Firms (How to Bill Replenishments Safely) | retainer invoice template | 70 | Needed |
| `/templates/motion-in-limine` | Motion in Limine Template: Excluding Prejudicial Evidence Before Trial | motion in limine template | 70 | Needed |
| `/templates/debt-settlement-agreement` | Debt Settlement and Mutual Release Agreement Template: Lump-Sum Discharge | debt settlement agreement template | 70 | Needed |
| `/templates/attorney-timesheet` | Attorney Timesheet Template & Billing Code Cheat Sheet | attorney timesheet template | 70 | Needed |
| `/templates/trademark-license-agreement` | Trademark License Agreement Template: Quality Control Clauses to Prevent Naked Licensing | trademark license agreement template | 70 | Needed |
| `/templates/personal-injury-client-intake-form` | Personal Injury Client Intake Form Template: Liability, Insurance, & Medical Records | personal injury client intake form | 50 | Needed |
| `/templates/non-engagement-letter` | Non-Engagement Letter Template: Declining Representation and Running Deadlines | non engagement letter | 50 | Needed |
| `/templates/patent-license-agreement` | Patent License Agreement Template: Royalty Calculations, Field of Use, & Sublicensing | patent license agreement template | 50 | Needed |
| `/templates/tolling-agreement` | Tolling Agreement Template: Pausing the Statute of Limitations During Negotiations | tolling agreement template | 40 | Needed |
| `/templates/settlement-agreement-and-release` | Mutual Settlement and Release Agreement Template: Dismissal with Prejudice Terms | settlement agreement and release template | 40 | Needed |
| `/templates/joint-representation-agreement` | Joint Representation Agreement & Dual Representation Conflict Waiver Template | joint representation agreement | 40 | Needed |
| `/templates/preservation-letter` | Spoliation & Evidence Preservation Letter Template for Opposing Counsel | preservation letter template | 30 | Needed |
| `/templates/criminal-defense-intake-form` | Criminal Defense Client Intake Questionnaire: Charges, Prior Record, & Arrest Facts | criminal defense intake form | 30 | Needed |
| `/templates/limited-scope-representation-agreement` | Limited Scope Representation Agreement Template: Unbundled Legal Services & Ethics | limited scope representation agreement | 30 | Needed |
| `/templates/mechanics-lien` | Mechanic's Lien Form & Notice of Intent Template: Statutory Deadlines by State | mechanics lien template | 30 | Needed |
| `/templates/law-firm-employee-handbook` | Law Firm Employee Handbook Template: Social Media, Confidentiality, & Remote Work | law firm employee handbook | 30 | Needed |
| `/templates/of-counsel-agreement` | Of Counsel Agreement Template: Compensation, Malpractice Insurance, & Supervision | of counsel agreement template | 20 | Needed |
| `/templates/legal-disclaimer` | Legal Disclaimer Template for Law Firm Websites, Newsletters, and Chatbots | disclaimer of legal advice | 20 | Needed |
| `/templates/estate-planning-intake-questionnaire` | Comprehensive Estate Planning Intake Questionnaire: Assets, Beneficiaries, & Trust Goals | estate planning intake questionnaire | 20 | Needed |
| `/templates/family-law-intake-questionnaire` | Family Law Client Intake Form: Custody, Assets, and Marital History Checklist | family law intake questionnaire | 20 | Needed |
| `/templates/conflict-waiver-letter` | Law Firm Conflict Waiver Letter Template: Informed Consent Under ABA Model Rule 1.7 | conflict waiver letter | 20 | Needed |
| `/templates/law-firm-intake-script` | Law Firm Intake Script: Qualifying Legal Leads on the First Call | law firm intake script | 20 | Needed |
| `/templates/client-disengagement-letter` | Client Disengagement & Termination Letter Template: Mitigating Malpractice Risk | client disengagement letter | 20 | Needed |
| `/templates/conflict-check` | Law Firm Conflict of Interest Check Template & Automated Conflict Checking SOP | conflict check template | 20 | Needed |
| `/templates/expert-witness-agreement` | Expert Witness Retainer Agreement Template: Deposition Rates & Non-Refundable Retainers | expert witness agreement template | 20 | Needed |
