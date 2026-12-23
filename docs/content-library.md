# The article library

The plan is the owner's SEO blueprint (Dec 2026): 180 articles, released over 46 weeks. **All 180 are written.** Volumes are the blueprint's monthly searches for the main phrase.

## Adding one

1. Research it. Prices come from the vendor's own page and carry the date (`verified:`). Law is read at its source.
2. Write `apps/web/content/library/<section>/<slug>.md`. Copy the shape of a finished one in the same section. A template also needs `documents/<slug>.md`; then run `node scripts/build-library-files.mjs <slug>` for the Word and PDF files.
3. Draw the cover: add a scene to `scripts/blog-covers/scenes.js`, then run `node scripts/blog-covers/render.mjs <slug>`.
4. With the site running, take the share picture: `node scripts/build-library-og.mjs http://127.0.0.1:3230 <slug>`.
5. `pnpm vitest run src/components/site/blog/library.test.ts` checks the length, search words, questions, sources, links, pictures, and overlap with every other article.

## Rules that aren't in the test

- `legal: yes` marks a page that states law or offers a document to sign. It shows on our own computers with a draft note. In production it stays hidden, and out of the hubs and the sitemap, until `reviewedBy:` and `reviewedAt:` name the attorney who read it.
- The blueprint says to change titles that promise something we can't show: "20-page contract in 5 minutes", "bulletproof", "#1", "half the time", "high-converting", "25%", "70%", and the old FTC non-compete rule. Rewrite those when their turn comes.
- Say what Spector doesn't do. Recheck its features in the code, not in an earlier article.
- Prices go stale. Recheck every page with `verified:` each quarter.

## Next: weeks 5 to 8

client-intake-form, legal-calendaring-software, motion-for-summary-judgment, virtual-receptionist-for-law-firms, legal-workflow-automation, law-firm-time-tracking-software, vendor-agreement, letter-of-intent, law-firm-client-intake, legal-document-automation, docusign-for-lawyers, legal-memo, best-legal-ai, engagement-letter, ledes-billing, mycase-alternatives.

## Guides (59)

| Address | Title | Main phrase | Searches | Status |
| --- | --- | --- | --- | --- |
| `/blog/law-practice-management-software` | Best Law Practice Management Software for Small to Mid-Sized Firms (2026) | law practice management software | 4,400 | Written |
| `/blog/contract-lifecycle-management-software` | Top Contract Lifecycle Management (CLM) Software: A Legal Ops Review | contract lifecycle management software | 2,400 | Written |
| `/blog/matter-management-software` | Top Matter Management Software for Corporate Legal Teams & Law Firms | matter management software | 1,300 | Written |
| `/blog/law-firm-billing-software` | Law Firm Billing Software: LEDES Invoicing, Time Tracking, & Trust Accounting | law firm billing software | 1,000 | Written |
| `/blog/legal-crm` | Best Legal CRM Software in 2026: Comparing Top Options for Law Firms | legal crm | 1,000 | Written |
| `/blog/contract-repository` | Building a Central Contract Repository: Search, Tagging, & Renewal Alerts | contract repository | 880 | Written |
| `/blog/chatgpt-for-lawyers` | ChatGPT for Lawyers: Ethics, Confidentiality, and Safe Prompting Guidelines | chatgpt for lawyers | 590 | Written |
| `/blog/legal-intake-software` | Best Legal Intake Software for Law Firms (How to Automate Lead Capture) | legal intake software | 590 | Written |
| `/blog/evergreen-retainer` | Evergreen Retainers Explained: How to Never Run Out of Client Funds on a Matter | evergreen retainer | 390 | Written |
| `/blog/legal-document-comparison-software` | Legal Document Comparison: Beyond Word Track Changes (Side-by-Side Diffing) | legal document comparison software | 70 | Written |
| `/blog/legal-client-onboarding` | Legal Client Onboarding Checklist: From First Call to Open Matter | legal client onboarding | 50 | Written |
| `/blog/confession-of-judgment` | Confession of Judgment Explained: Enforceability, State Bans, and Commercial Loans | confession of judgment | Written |
| `/blog/how-to-redline-a-contract` | How to Redline a Contract: Attorney Etiquette, Best Practices, and AI Tools | how to redline a contract | Written |
| `/blog/unbundled-legal-services` | How to Offer Unbundled Legal Services Profitably (Without Malpractice Risks) | unbundled legal services | Written |
| `/blog/attorney-retainer-fee` | Attorney Retainer Fees Explained: Trust Accounting, Agreements, and Best Practices | attorney retainer fee | Written |
| `/blog/best-legal-ai` | Best Legal AI Tools in 2026: An Honest Comparison for Law Firms | best legal ai | Written |
| `/blog/legal-workflow-automation` | Legal Workflow Automation: 7 Manual Tasks Law Firms Should Automate First | legal workflow automation | Written |
| `/blog/attorney-lien` | Attorney Charging Liens and Retaining Liens: Enforceability and Ethical Limitations | attorney lien | Written |
| `/blog/how-to-start-a-law-firm` | How to Start a Modern Law Firm in 2026: Tech Stack, Budget, & Ethics Checklist | how to start a law firm | Written |
| `/blog/legal-calendaring-software` | Best Legal Calendaring Software: Court Rules, Deadlines, & Outlook/Google Sync | legal calendaring software | Written |
| `/blog/legal-document-automation` | Legal Document Automation 101: Streamlining Contracts, Retainers, and Briefs | legal document automation | Written |
| `/blog/request-for-production-of-documents` | Drafting Requests for Production of Documents (RFP): Standard Definitions & Instructions | request for production of documents | Written |
| `/blog/law-firm-kpis` | 12 Essential Law Firm KPIs Every Managing Partner Should Track | law firm kpis | Written |
| `/blog/law-firm-cybersecurity` | Law Firm Cybersecurity Checklist: Protecting Client Data & Passing Bar Audits | law firm cybersecurity | Written |
| `/blog/ledes-billing` | LEDES Billing 101: Understanding UTBMS Codes and Electronic Legal Invoicing | ledes billing | Written |
| `/blog/generative-ai-for-lawyers` | Generative AI for Lawyers: Where It Helps, Where It Fails, and How to Use It Safely | generative ai for lawyers | Written |
| `/blog/how-to-write-a-legal-brief` | How to Write a Persuasive Legal Brief: Formatting, Headings, and Authority Citations | how to write a legal brief | Written |
| `/blog/law-firm-time-tracking-software` | Automated Time Tracking for Lawyers: Capture Billable Hours Without Manual Timers | law firm time tracking software | Written |
| `/blog/virtual-law-firm` | How to Launch a Virtual Law Firm: Cloud Workspace, Remote Intake, & Trust Accounting | virtual law firm | Written |
| `/blog/virtual-receptionist-for-law-firms` | Virtual Receptionist vs. Automated Intake: How Law Firms Capture 24/7 Inquiries | virtual receptionist for law firms | Written |
| `/blog/attorney-client-relationship` | When Does an Attorney-Client Relationship Begin? The Legal Test & Disclaimers | attorney client relationship | Written |
| `/blog/law-firm-client-intake` | How to Modernize Your Legal Client Intake: Reduce Drop-off & Save Hours | legal client intake | Written |
| `/blog/law-firm-succession-planning` | Law Firm Succession Planning Checklist: Selling or Transitioning an Active Practice | law firm succession planning | Written |
| `/blog/legal-tech-ai` | Legal Tech AI in 2026: What Firms Are Actually Using | legal tech ai | Written |
| `/blog/hipaa-compliance-for-law-firms` | HIPAA Compliance for Law Firms: Are Attorneys Considered Business Associates? | hipaa compliance for law firms | Written |
| `/blog/law-firm-marketing-software` | Law Firm Marketing Software: Lead Capture, Automated Nurture, and Conversion | law firm marketing software | Written |
| `/blog/voip-for-law-firms` | Best VoIP Phone Systems for Law Firms: Call Recording, Privilege, & Case Logging | voip for law firms | Written |
| `/blog/client-portal-for-law-firms` | Why Every Law Firm Needs a Secure Client Portal (And What Clients Expect) | client portal for law firms | Written |
| `/blog/how-to-draft-a-contract` | How to Draft a Contract from Scratch: Essential Clauses, Structure, & Checklist | how to draft a contract | Written |
| `/blog/iolta-accounting` | IOLTA Trust Accounting Rules: Avoiding the #1 State Bar Ethics Violation | iolta accounting | Written |
| `/blog/law-firm-credit-card-processing` | Law Firm Credit Card Processing: Operating vs. Trust Account Surcharge Rules | law firm credit card processing | Written |
| `/blog/law-firm-profit-margin` | Average Law Firm Profit Margins: How Automation Boosts Realization by 25% | law firm profit margin | Written |
| `/blog/legal-redlining` | The Modern Guide to Legal Redlining: Moving from Word Track Changes to AI | legal redlining | Written |
| `/blog/alternative-fee-arrangements` | Alternative Fee Arrangements (AFAs): Fixed Fees, Success Bonuses, & Phased Billing | alternative fee arrangements | Written |
| `/blog/contract-drafting-ai` | Can AI Draft Legal Contracts? Accuracy, Risks, and Best Practices for Attorneys | contract drafting ai | Written |
| `/blog/law-firm-onboarding` | Law Firm Associate & Staff Onboarding Checklist: Fast-Tracking Productivity | law firm onboarding | Written |
| `/blog/trust-account-reconciliation` | Monthly Trust Account Reconciliation for Law Firms: 3-Way Audit Checklist | trust account reconciliation | Written |
| `/blog/ai-prompts-for-lawyers` | 25 Battle-Tested AI Prompts for Contract Review, Drafting, and Case Research | ai prompts for lawyers | Written |
| `/blog/cloud-storage-for-lawyers` | Cloud Storage for Lawyers: Ethics, Security, and ABA Compliance Checklist | cloud storage for lawyers | Written |
| `/blog/document-management-for-lawyers` | Document Management for Law Firms: Organizing Files, Versions, and Privileged Docs | document management for lawyers | Written |
| `/blog/law-firm-realization-rate` | What is a Good Law Firm Realization Rate? (And How to Fix Leaked Time) | law firm realization rate | Written |
| `/blog/lawyer-advertising-rules` | ABA Model Rule 7.1: Lawyer Advertising Rules, Testimonials, and Social Media Guidelines | lawyer advertising rules | Written |
| `/blog/ai-for-small-law-firms` | The Small Law Firm's Guide to Legal AI: Leveling the Playing Field Without Big Tech Budgets | ai for small law firms | Written |
| `/blog/law-firm-billing-guidelines` | Standard Law Firm Billing Guidelines: What Corporate In-House Teams Reject | law firm billing guidelines | Written |
| `/blog/ai-tools-for-paralegals` | Top AI Tools for Paralegals: Automating Drafting, Summaries, and Redlining | ai tools for paralegals | Written |
| `/blog/docusign-for-lawyers` | DocuSign for Lawyers vs. Dedicated Legal E-Signature Suites: What's Missing? | docusign for lawyers | Written |
| `/blog/engagement-letter-automation` | How to Automate Engagement Letters & Fee Agreements (With E-Sign) | engagement letter automation | Written |
| `/blog/google-workspace-for-lawyers` | Is Google Workspace Ethical for Lawyers? ABA Compliance & Security Setup | google workspace for lawyers | Written |
| `/blog/how-to-use-ai-for-contract-review` | Step-by-Step Guide: How to Review a 20-Page Contract with AI in 5 Minutes | how to use ai for contract review | Written |

## Comparisons (9)

| Address | Title | Main phrase | Searches | Status |
| --- | --- | --- | --- | --- |
| `/compare/harvey-ai-pricing` | Harvey AI Pricing Guide: How Much Does It Cost & Top Accessible Alternatives | harvey ai pricing | 390 | Written |
| `/compare/operating-agreement-vs-bylaws` | Operating Agreement vs. Bylaws: Differences, Filing Requirements, and Governance | operating agreement vs bylaws | Written |
| `/compare/clio-alternatives` | Top 7 Clio Alternatives for Law Firms in 2026: Comparing Pricing, Intake, & AI | clio alternatives | Written |
| `/compare/harvey-ai-alternatives` | Top 5 Harvey AI Alternatives for Law Firms in 2026 | harvey ai alternatives | Written |
| `/compare/harvey-ai-review` | Harvey AI Review: Features, Limitations, and Who It's Actually For | harvey ai review | Written |
| `/compare/mycase-alternatives` | Best MyCase Alternatives: Modern Law Practice Management with Built-in AI | mycase alternatives | Written |
| `/compare/spellbook-ai-pricing` | Spellbook AI Pricing Breakdown: What Lawyers Need to Know | spellbook ai pricing | Written |
| `/compare/engagement-letter-vs-retainer-agreement` | Engagement Letter vs. Retainer Agreement: Differences, Fee Clauses, and Bar Rules | engagement letter vs retainer agreement | Written |
| `/compare/microsoft-365-vs-google-workspace-for-lawyers` | Microsoft 365 vs. Google Workspace for Law Firms: Security, Redlining, & Legal Tech Fit | microsoft 365 vs google workspace for lawyers | Written |

## Clauses (6)

| Address | Title | Main phrase | Searches | Status |
| --- | --- | --- | --- | --- |
| `/clauses/severability` | Severability Clause Explained: Enforceability, Standard Phrasing, & Red Flags | severability clause | 2,400 | Written |
| `/clauses/non-disparagement` | Non-Disparagement Clauses: Scope, Exceptions, & Drafting Pitfalls | non disparagement clause | Written |
| `/clauses/limitation-of-liability` | Limitation of Liability Clauses: Cap Types, Carve-Outs, and Risk Review | limitation of liability clause | Written |
| `/clauses/integration` | Integration Clauses (Merger Clauses): Why Boilerplate Matters in Litigation | integration clause | Written |
| `/clauses/liquidated-damages` | Liquidated Damages Clauses: Enforceability Rules & Penalty Doctrines | liquidated damages clause | Written |
| `/clauses/confidentiality` | Drafting a Strong Confidentiality Clause: Key Elements & Common Exceptions | confidentiality clause | Written |

## Templates (106)

| Address | Title | Main phrase | Searches | Status |
| --- | --- | --- | --- | --- |
| `/templates/offer-letter` | Executive & Employee Offer Letter Template: At-Will Disclaimers & Contingencies | offer letter template | 3,600 | Written |
| `/templates/independent-contractor-agreement` | Independent Contractor Agreement Template & Drafting Checklist | independent contractor agreement template | 2,400 | Written |
| `/templates/construction-contract` | General Contractor & Construction Contract Template: Scope, Retainage, & Delay Penalties | construction contract template | 1,600 | Written |
| `/templates/letter-of-intent` | Letter of Intent (LOI) Template: Binding vs. Non-Binding Clauses & Term Sheet Checklist | letter of intent template | Written |
| `/templates/sublease-agreement` | Commercial Sublease Agreement Template: Landlord Consent & Indemnity | sublease agreement template | Written |
| `/templates/affidavit` | General Affidavit Template: Sworn Statement Formatting & Jurat Language | affidavit template | Written |
| `/templates/demand-letter` | Formal Demand Letter Template: Structure, Language, and Legal Standards | demand letter template | Written |
| `/templates/legal-memo` | How to Write a Legal Memorandum: Structure, IRAC Method, and Free Template | legal memo template | Written |
| `/templates/separation-agreement` | Employee Separation Agreement Template: General Release, Severance, & Non-Disparagement | separation agreement template | Written |
| `/templates/service-agreement` | Master Services Agreement Template: Standard Clauses & Scope of Work | service agreement template | Written |
| `/templates/board-minutes` | Corporate Board Minutes Template: Quorum, Resolutions, and Fiduciary Duty Records | board minutes template | Written |
| `/templates/case-brief` | Case Brief Template: How to Brief Legal Cases in Half the Time with AI | case brief template | Written |
| `/templates/client-intake-form` | Client Intake Form Templates for Law Firms (How to Digitize Client Intake) | client intake form | Written |
| `/templates/commercial-lease-agreement` | Commercial Lease Agreement Template: Key Terms Tenants & Landlords Miss | commercial lease agreement template | Written |
| `/templates/employment-agreement` | Executive Employment Agreement Template: Compensation, Equity, & Restrictive Covenants | employment agreement template | Written |
| `/templates/engagement-letter` | How to Draft a Bulletproof Attorney Engagement Letter (With Free Sample) | engagement letter | Written |
| `/templates/privacy-policy` | GDPR & CCPA Compliant Privacy Policy Template for Tech Companies | privacy policy template | Written |
| `/templates/release-of-liability` | Release of Liability & Waiver Template: Essential Enforceability Protections | release of liability template | Written |
| `/templates/durable-power-of-attorney` | Durable Financial Power of Attorney Template: Incapacity Clauses & Agent Powers | durable power of attorney template | Written |
| `/templates/property-management-agreement` | Property Management Agreement Template: Leasing Authority, Fees, and Indemnity | property management agreement template | Written |
| `/templates/consulting-agreement` | Standard Consulting Agreement Template: IP Assignment & Retainer Rules | consulting agreement template | Written |
| `/templates/subcontractor-agreement` | Subcontractor Agreement Template: Indemnity, Payment Terms, & Scope | subcontractor agreement template | Written |
| `/templates/corporate-resolution` | Corporate Resolution Template: Authorizing Banking, Contracts, & Officer Powers | corporate resolution template | Written |
| `/templates/bylaws` | Corporate Bylaws Template: Shareholder Meetings, Voting Rights, & Director Rules | bylaws template | Written |
| `/templates/motion-for-summary-judgment` | Motion for Summary Judgment Template: Undisputed Facts & Legal Argument Structure | motion for summary judgment template | Written |
| `/templates/motion-to-dismiss` | Motion to Dismiss Template (FRCP Rule 12(b)(6)): Standard of Review & Argument Structure | motion to dismiss template | Written |
| `/templates/cease-and-desist` | Cease and Desist Letter Template: Trademark, Copyright, & Harassment | cease and desist template | Written |
| `/templates/equipment-lease-agreement` | Commercial Equipment Lease Agreement Template: Maintenance, Insurance, & Buyout | equipment lease agreement template | Written |
| `/templates/influencer-contract` | Influencer Brand Ambassador Agreement Template: FTC Disclosures, Deliverables, & IP | influencer contract template | Written |
| `/templates/intercreditor-agreement` | Intercreditor Agreement Template: Senior vs. Subordinated Debt Lien Priorities | intercreditor agreement | Written |
| `/templates/revocable-living-trust` | Revocable Living Trust Template: Funding, Trustee Duties, and Pour-Over Wills | revocable living trust template | Written |
| `/templates/shareholders-agreement` | Shareholders Agreement Template: Drag-Along, Tag-Along, and Buy-Sell Provisions | shareholders agreement template | Written |
| `/templates/asset-purchase-agreement` | Asset Purchase Agreement (APA) Template: Assumed Liabilities & Bill of Sale Carveouts | asset purchase agreement template | Written |
| `/templates/codicil-to-will` | Codicil to Will Template: How to Amend a Last Will and Testament Validly | codicil to will template | Written |
| `/templates/contract-amendment` | Contract Amendment Template: How to Modify an Existing Agreement Without Invalidation | contract amendment template | Written |
| `/templates/contract-review-checklist` | The 15-Point Commercial Contract Review Checklist for In-House Counsel | contract review checklist | Written |
| `/templates/non-compete-agreement` | Non-Compete Agreement Template: State Enforceability Limits & FTC Compliance Rules | non compete agreement template | Written |
| `/templates/term-sheet` | Venture Capital Term Sheet Template: Liquidation Preferences, Dilution, & Governance | term sheet template | Written |
| `/templates/vendor-agreement` | Standard Vendor Agreement Template: SOW, SLA, and Indemnification Terms | vendor agreement template | Written |
| `/templates/business-associate-agreement` | HIPAA Business Associate Agreement (BAA) Template: Mandatory Provisions & Breach Notice | business associate agreement template | Written |
| `/templates/joint-defense-agreement` | Joint Defense Agreement (JDA) Template: Common Interest Privilege & Waivers | joint defense agreement | Written |
| `/templates/lien-waiver` | Construction Lien Waiver Template: Protecting Owners & Contractors Against Liens | lien waiver template | Written |
| `/templates/sponsorship-agreement` | Corporate Sponsorship Agreement Template: Exclusivity, IP Usage, & Cancellation Rights | sponsorship agreement template | Written |
| `/templates/distribution-agreement` | Exclusive Distribution Agreement Template: Territory, Quotas, & Termination | distribution agreement template | Written |
| `/templates/intellectual-property-assignment-agreement` | IP Assignment Agreement Template: Work-for-Hire Rules & Patent Carve-Outs | intellectual property assignment agreement | Written |
| `/templates/litigation-hold-letter` | Litigation Hold Letter Template: How to Preserve ESI & Prevent Spoliation Claims | litigation hold letter | Written |
| `/templates/llc-resolution` | LLC Member & Manager Resolution Template (With Free Downloadable Sample) | llc resolution template | Written |
| `/templates/software-license-agreement` | Software License Agreement (EULA) Template: Seat Limits, Warranty, & IP Rights | software license agreement template | Written |
| `/templates/trademark-assignment-agreement` | Trademark Assignment Agreement Template: Goodwill Transfer & USPTO Requirements | trademark assignment agreement | Written |
| `/templates/warranty-deed` | General vs. Special Warranty Deed Template: Covenants of Title & Grantee Language | warranty deed template | Written |
| `/templates/data-processing-agreement` | Data Processing Agreement (DPA) Template: Standard Contractual Clauses (SCCs) | data processing agreement template | Written |
| `/templates/saas-agreement` | SaaS Master Subscription Agreement (MSA) Template: SLA, Uptime, & IP Carveouts | saas agreement template | Written |
| `/templates/stock-purchase-agreement` | Stock Purchase Agreement (SPA) Template: Reps & Warranties, Escrow, and Indemnity | stock purchase agreement template | Written |
| `/templates/addendum` | Contract Addendum Template: Proper Numbering, Incorporation, and Execution | addendum template | Written |
| `/templates/declaration-under-penalty-of-perjury` | Declaration Under Penalty of Perjury Template: 28 U.S.C. § 1746 Formatting Rules | declaration under penalty of perjury | Written |
| `/templates/eula` | End User License Agreement (EULA) Template: Protecting Proprietary Software | eula template | Written |
| `/templates/indemnity-agreement` | Hold Harmless & Indemnity Agreement Template: Unilateral vs. Mutual Protections | indemnity agreement template | Written |
| `/templates/legal-due-diligence-checklist` | M&A Legal Due Diligence Checklist: Document Requests for In-House & Outside Counsel | legal due diligence checklist | Written |
| `/templates/letter-of-representation` | Letter of Representation Template: Formal Notice of Appearance to Insurers & Opposing Counsel | letter of representation template | Written |
| `/templates/medical-records-release-form` | HIPAA Compliant Medical Records Release Form Template for Personal Injury Cases | medical records release form template | Written |
| `/templates/escrow-agreement` | Commercial Escrow Agreement Template: Release Conditions & Escrow Agent Duties | escrow agreement template | Written |
| `/templates/internship-agreement` | Unpaid vs. Paid Internship Agreement Template: FLSA Primary Beneficiary Test | internship agreement template | Written |
| `/templates/law-firm-business-plan` | Law Firm Business Plan Template: Financial Projections, Overhead, & Client Acquisition | law firm business plan template | Written |
| `/templates/nda-for-software-development` | NDA for Software Development: IP Ownership, Source Code Secrecy, & Non-Solicit | nda for software development | Written |
| `/templates/notice-of-deposition` | Notice of Deposition Template (FRCP Rule 30(b)(6)): Corporate Representative Topics | notice of deposition template | Written |
| `/templates/proposed-order` | Proposed Order Template for Federal and State Courts: Caption & Ruling Language | proposed order template | Written |
| `/templates/remote-work-agreement` | Remote Work Policy & Telecommuting Agreement Template for Employers | remote work agreement template | Written |
| `/templates/reseller-agreement` | SaaS & Hardware Reseller Agreement Template: Margins, Support, and IP Licensing | reseller agreement template | Written |
| `/templates/closing-binder` | How to Assemble a Digital Closing Binder: Indexing, Executed Copies, & Exhibits | closing binder | Written |
| `/templates/closing-statement` | Real Estate Closing Statement Template: Escrow Accounting, Prorations, and Debits | closing statement template | Written |
| `/templates/contract-playbook` | How to Create a Contract Negotiation Playbook (With Free Legal Ops Template) | contract playbook template | Written |
| `/templates/convertible-note` | Convertible Promissory Note Template: Interest Accrual, Maturity, & Qualified Financing | convertible note template | Written |
| `/templates/deposition-summary` | Deposition Summary Template: Page-Line Format & AI-Assisted Summarization | deposition summary template | Written |
| `/templates/due-diligence-questionnaire` | Legal Due Diligence Questionnaire (DDQ) Template for Corporate Acquisitions | due diligence questionnaire template | Written |
| `/templates/notice-of-appearance` | Notice of Appearance Template: Federal and State Court Pleading Formats | notice of appearance template | Written |
| `/templates/safe-agreement` | Y Combinator SAFE Agreement Template Explained: Valuation Caps & Discount Rules | safe agreement template | Written |
| `/templates/security-agreement` | UCC Security Agreement Template: Perfecting Security Interests Under Article 9 | security agreement template | Written |
| `/templates/subordination-agreement` | Debt & Lien Subordination Agreement Template: Standstill Periods & Priority Rights | subordination agreement template | Written |
| `/templates/work-made-for-hire-agreement` | Work Made for Hire Agreement Template: Section 101 Copyright Assignment Carveouts | work made for hire agreement template | Written |
| `/templates/attorney-timesheet` | Attorney Timesheet Template & Billing Code Cheat Sheet | attorney timesheet template | Written |
| `/templates/debt-settlement-agreement` | Debt Settlement and Mutual Release Agreement Template: Lump-Sum Discharge | debt settlement agreement template | Written |
| `/templates/law-firm-partnership-agreement` | Law Firm Partnership Agreement Template: Equity Distribution & Partner Departures | law firm partnership agreement | Written |
| `/templates/legal-fee-agreement` | Drafting an Ethical Legal Fee Agreement: Clear Hourly, Retainer, and Contingency Terms | legal fee agreement | Written |
| `/templates/motion-in-limine` | Motion in Limine Template: Excluding Prejudicial Evidence Before Trial | motion in limine template | Written |
| `/templates/retainer-invoice` | Retainer Invoice Template for Law Firms (How to Bill Replenishments Safely) | retainer invoice template | Written |
| `/templates/trademark-license-agreement` | Trademark License Agreement Template: Quality Control Clauses to Prevent Naked Licensing | trademark license agreement template | Written |
| `/templates/non-engagement-letter` | Non-Engagement Letter Template: Declining Representation and Running Deadlines | non engagement letter | Written |
| `/templates/patent-license-agreement` | Patent License Agreement Template: Royalty Calculations, Field of Use, & Sublicensing | patent license agreement template | Written |
| `/templates/personal-injury-client-intake-form` | Personal Injury Client Intake Form Template: Liability, Insurance, & Medical Records | personal injury client intake form | Written |
| `/templates/joint-representation-agreement` | Joint Representation Agreement & Dual Representation Conflict Waiver Template | joint representation agreement | Written |
| `/templates/settlement-agreement-and-release` | Mutual Settlement and Release Agreement Template: Dismissal with Prejudice Terms | settlement agreement and release template | Written |
| `/templates/tolling-agreement` | Tolling Agreement Template: Pausing the Statute of Limitations During Negotiations | tolling agreement template | Written |
| `/templates/criminal-defense-intake-form` | Criminal Defense Client Intake Questionnaire: Charges, Prior Record, & Arrest Facts | criminal defense intake form | Written |
| `/templates/law-firm-employee-handbook` | Law Firm Employee Handbook Template: Social Media, Confidentiality, & Remote Work | law firm employee handbook | Written |
| `/templates/limited-scope-representation-agreement` | Limited Scope Representation Agreement Template: Unbundled Legal Services & Ethics | limited scope representation agreement | Written |
| `/templates/mechanics-lien` | Mechanic's Lien Form & Notice of Intent Template: Statutory Deadlines by State | mechanics lien template | Written |
| `/templates/preservation-letter` | Spoliation & Evidence Preservation Letter Template for Opposing Counsel | preservation letter template | Written |
| `/templates/client-disengagement-letter` | Client Disengagement & Termination Letter Template: Mitigating Malpractice Risk | client disengagement letter | Written |
| `/templates/conflict-check` | Law Firm Conflict of Interest Check Template & Automated Conflict Checking SOP | conflict check template | Written |
| `/templates/conflict-waiver-letter` | Law Firm Conflict Waiver Letter Template: Informed Consent Under ABA Model Rule 1.7 | conflict waiver letter | Written |
| `/templates/estate-planning-intake-questionnaire` | Comprehensive Estate Planning Intake Questionnaire: Assets, Beneficiaries, & Trust Goals | estate planning intake questionnaire | Written |
| `/templates/expert-witness-agreement` | Expert Witness Retainer Agreement Template: Deposition Rates & Non-Refundable Retainers | expert witness agreement template | Written |
| `/templates/family-law-intake-questionnaire` | Family Law Client Intake Form: Custody, Assets, and Marital History Checklist | family law intake questionnaire | Written |
| `/templates/law-firm-intake-script` | The High-Converting Law Firm Intake Script: Qualifying Legal Leads in 5 Minutes | law firm intake script | Written |
| `/templates/legal-disclaimer` | Legal Disclaimer Template for Law Firm Websites, Newsletters, and Chatbots | disclaimer of legal advice | Written |
| `/templates/of-counsel-agreement` | Of Counsel Agreement Template: Compensation, Malpractice Insurance, & Supervision | of counsel agreement template | Written |
