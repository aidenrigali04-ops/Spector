# Competitive landscape: AI medical-record review, chronologies, case review and demand letters for US plaintiff PI firms (as of 2026-12-13)

Method note: about 20 searches and fetches. Filevine support pages returned HTTP 403 to direct fetch, so the Filevine MedChron details below come from search-engine extracts of those support pages (the URLs are cited). Much of the comparison material is published by competing vendors (Tavrn, CaseBridge, MedLegal AI, InFactIQ, LlamaLab), and that is flagged where it applies. "Marketing" means the vendor's own claim. "Independent" means press reporting or a third party with no product in the category.

## 1. Which products do this today, and what do they do?

### Takeaway
The core of the "sourced case review" pipeline is already sold by at least five well-funded PI-specific vendors (EvenUp, Supio, Eve, Filevine, and smaller players such as Precedent, ProPlaintiff and Tavrn): source-linked chronologies, missing-records and treatment-gap flags, and demand drafting. Filevine MedChron (2026) even lets users correct events and regenerate with those corrections. What is not visibly marketed anywhere is a page-quality / unreadable-page report, an explicit "unverified" state per finding, or ranked alerts with explained uncertainty.

### Cited Findings

**EvenUp (PI demand leader)**
- Products include MedChrons (AI medical chronology), Express (AI-generated) and Expert-Reviewed demand tiers, case valuation, negotiation prep and discovery support. Integrates with Litify, SmartAdvocate and Filevine (per Tavrn, a competitor) — [Tavrn, updated 2026-11-03](https://www.tavrn.ai/blog/best-ai-demand-letter-service)
- Case Preparation product (marketing) "flags missing medical bills and records, treatment gaps, and problems or priors" before a demand is drafted. Bills are handled as "automated bill reconciliation per provider", not explicitly duplicate detection — [EvenUp Case Preparation](https://www.evenuplaw.com/products/case-and-negotiation-preparation/), via [search extract](https://www.evenuplaw.com/evaluating-evenup-faq/)
- Medical Management (launched 2025-12-04): an interactive treatment timeline available "within an hour of uploading case files". It "flags treatment gaps, missed appointments and missing medical bills or records before they impact case value" and identifies recommended care (MRIs, injections, surgery). Treatment Check-In Agents contact clients by SMS or voice in English and Spanish. EvenUp's own data: 43% of cases eventually have gaps of more than 30 days — [LawSites, Dec 2025](https://www.lawnext.com/2025/12/evenup-launches-medical-management-tool-to-address-treatment-gaps-in-personal-injury-cases.html)
- Core model "Piai", which EvenUp says is trained on hundreds of thousands of injury cases and millions of medical records (marketing) — [Business Wire, 2025-10-07](https://www.businesswire.com/news/home/20251007138957/en/EvenUp-Raises-$150M-Series-E-at-$2B-Valuation-to-Redefine-Personal-Injury-Law-and-Level-the-Playing-Field-for-Injury-Victims)
- Human in the loop: the Expert-Reviewed tier is "drafted by AI plus EvenUp's team of more than 150 legal professionals". EvenUp states that "relying solely on LLMs is not currently a dependable solution" — [EvenUp blog](https://www.evenuplaw.com/blog/leveraging-ai-human-review-in-demand-letters-the-evenup-difference/)
- Independent: Business Insider (Dec 2024) reported that EvenUp relied heavily on human workers. Former staff said supervisors told them not to use the AI because it was unreliable, and described missed injuries, fabricated conditions and wrongly recorded visits. BI found no evidence that these errors reached client-facing output. Coverage seen here is secondary — [Slashdot summary of BI](https://slashdot.org/story/24/12/13/154228/legal-tech-unicorn-evenup-relied-heavily-on-humans-despite-ai-claims); [OpenTools](https://opentools.ai/news/evenups-ai-overpromise-legal-tech-startup-faces-scrutiny)
- Pricing is not published. Third-party estimates put MedChrons at "$300–$800+ per case" ([CaseBridge, a competitor, 2026-02-20](https://casebridge-legal.com/blog/medical-chronology-software-comparison.html)) and demands at a "base fee starting at $300 per demand" ([search summary of buyer guides](https://thelegalprompts.com/blog/best-ai-demand-letter-software)). Per-demand pricing is described as suiting firms with 20+ demands a month — [FirmPilot](https://firmpilot.com/blog/top-ai-tools-for-personal-injury-lawyers/)
- Scale (marketing): 10,000 cases a week on the platform; largest customer pays over $4M a year (reported by Fortune, per search summary) — [Yahoo/Fortune](https://finance.yahoo.com/news/exclusive-evenup-raises-150-million-103540048.html)

**Supio**
- Chronology page (marketing): "pins every fact to the source"; cross-links events, providers, injuries and treatment; "human subject matter experts verify every chronology for accuracy"; "Case Signals" flags gaps, undiagnosed injuries and missing documents; there is a "Missing Bills" view; the chronology is "editable in an instant", including by asking Supio Agent; it filters by provider (no standalone provider list described). Nothing on duplicates or illegible pages — [Supio Medical Chronologies](https://www.supio.com/products/medical-chronologies)
- A competitor says Supio's Case Ledger checks for duplicate or possibly unrelated charges (unverified, from InFactIQ) — [InFactIQ](https://infactiq.com/blog/best-medical-record-analysis-software-for-litigation-and-claims)
- Supio Agent ("end-to-end agentic AI platform for plaintiff law") and Supio Intake launched 2026-05-14. The agent builds chronologies, drafts demands and litigation documents, and tracks liens and medical expenses — [readbeyondthebar](https://readbeyondthebar.com/companies/supio); [Tavrn 2026 guide](https://www.tavrn.ai/blog/ai-software-for-personal-injury-practices)
- Claims 97% accuracy with human-in-the-loop verification (marketing, via competitor Tavrn). Integrations: two-way with SmartAdvocate; data transfer with MyCase and CASEpeer — [Tavrn](https://www.tavrn.ai/blog/best-ai-demand-letter-service). Thomson Reuters partnership (Westlaw content) — [Thomson Reuters](https://legal.thomsonreuters.com/blog/thomson-reuters-and-supio-ai-partnership-improves-personal-injury-case-outcomes/)
- Pricing: "per-case with unlimited users and pages" ([MedLegal AI, a competitor, 2026-09-02](https://medicalai.law/blog/best-ai-medical-record-summary-tools-for-law-firms-2026)); "monthly subscription plus $50–$150 per case" ([CaseBridge](https://casebridge-legal.com/blog/medical-chronology-software-comparison.html)). Target: mid-size and mid-market firms, PI and mass tort.

**Eve (eve.legal)**
- Medical chronology analysis, visual injury timelines, and verdict and settlement data cited in demand arguments, with Express and Expert-Reviewed options (per competitor Tavrn). Custom-quote pricing — [Tavrn](https://www.tavrn.ai/blog/best-ai-demand-letter-service)
- Rebranded the platform as "EveOS", an AI-native operating system for plaintiff firms, in June 2026 (single profile, search summary) — [YesPress](https://yespress.io/eve)
- Covers PI, med-mal, workers' comp, SSD and employment. Firm counts conflict: "1,200+ firms" ([MedLegal AI](https://medicalai.law/blog/best-ai-medical-record-summary-tools-for-law-firms-2026)), "450+ plaintiff firms, 200,000 cases" ([TFN](https://techfundingnews.com/san-francisco-legal-ai-startup-eve-raises-103m-unicorn/)), and "more than 350 firms partnered in 2025" ([Eve blog](https://www.eve.legal/blogs/the-next-chapter-in-ai-transformation-for-law-firms))

**Filevine (case management with native AI: MedChron, DemandsAI)**
- MedChron builds a treatment chronology from a project's records. Users "review and correct events, regenerate the chronology so corrections carry through". MedChron "builds a new version of the chronology using your corrections as context, and updates the case overview, the patient profile, and details like treatment gaps to match." PDF export — [Filevine support: MedChron Review and Edit](https://support.filevine.com/hc/en-us/articles/57719562317083-MedChron-Review-and-Edit) (search extract; direct fetch returned 403)
- August 2026 release: AI detection of missing records, flags for treatment gaps over 30 days, and separation of multiple encounters on one page — [Filevine August 2026 Release Notes](https://support.filevine.com/hc/en-us/articles/54134150636315-August-2026-Release-Notes) (search extract)
- Hyperlinked summaries, interactive filters and a keyword index. Free with the Filevine AI add-on (price not published); non-customers get a 1,000-page trial — [MedLegal AI](https://medicalai.law/blog/best-ai-medical-record-summary-tools-for-law-firms-2026). MedChron "links extracted treatments and diagnoses to source documents" — [Tavrn](https://www.tavrn.ai/blog/best-ai-demand-letter-service)
- DemandsAI generates demand packages from firm templates. Reviews mention "a steeper learning curve during onboarding" — [Tavrn](https://www.tavrn.ai/blog/best-ai-demand-letter-service); [medrecords.ai review](https://medrecords.ai/reports/filevine-review/)
- DepoCopilot: no source found in this pass (see Gaps).

**Precedent**
- Demand Composer (2024 launch). CPT-level itemised billing; multiplier, per diem and hybrid damages methods. Integrates with Clio, SmartAdvocate and Litify — [PR Newswire](https://www.prnewswire.com/news-releases/precedent-debuts-demand-composer-ai-driven-solution-for-demand-letter-creation-302177956.html); [Tavrn](https://www.tavrn.ai/blog/best-ai-demand-letter-service)
- $275 flat per demand with unlimited pages and revisions (its own site). The 2024 press release gave $100–$175 by volume. One tracker reported precedent.com redirecting to a domain marketplace as of Sept 2026, so its status is uncertain — [Precedent AI Demands](https://precedent.com/solutions/ai-demands/); [search summary](https://thelegalprompts.com/blog/best-ai-demand-letter-software)

**Other PI-specific demand and chronology vendors**
- ProPlaintiff AI: visual injury timelines that link diagnoses and treatment to source pages; judicial opinion research; credit-based tiers; claims HIPAA and SOC 2 — [Tavrn](https://www.tavrn.ai/blog/best-ai-demand-letter-service). Unconfirmed third-party tiers of $99.99–$999.99 a month — [search summary](https://www.thelawgpt.com/blog/best-ai-demand-letter-software-2026)
- Tavrn: OCR to structured chronologies, from record retrieval through demand; integrates with Litify, Clio and Filevine (self-described). One guide reports $299.99 a month for 20 requests — [Tavrn](https://www.tavrn.ai/blog/best-ai-demand-letter-service); [Vaquill](https://www.vaquill.ai/blog/personal-injury-ai-guide)
- Settlement Intelligence: structures demands around ICD-10 codes and treatment sequencing for carrier valuation software (Colossus-style). $24,000 a year (Advanced) to $60,000+ a year (Professional); for firms with 200+ demands a year — [Tavrn](https://www.tavrn.ai/blog/best-ai-demand-letter-service)
- AI Demand Pro: $200–$550 per demand, 15–30 minute turnaround, CASEpeer integration — [Tavrn](https://www.tavrn.ai/blog/best-ai-demand-letter-service)
- CaseBridge (MedRecords AI): page-cited chronology and diagnosis list; a named nurse checks every finding against the source page and signs; $695 per case up to 1,500 pages, $895 up to 3,500; 7 business days — [CaseBridge](https://casebridge-legal.com/blog/medical-chronology-software-comparison.html)
- Legalyze: $500 a month (5,000 pages) to $2,000 a month (40,000 pages); InPractice AI: $0.05 per page; Dodonai: about $25–$83 a month — [CaseBridge](https://casebridge-legal.com/blog/medical-chronology-software-comparison.html); [MedLegal AI](https://medicalai.law/blog/best-ai-medical-record-summary-tools-for-law-firms-2026)
- MedLegal AI (med-mal focus): every finding cited to a record page, physician-reviewed; $19 per case or $49–$499 a month — [MedLegal AI](https://medicalai.law/blog/best-ai-medical-record-summary-tools-for-law-firms-2026)

**Insurer and defense-side record-review vendors (adjacent)**
- Wisedocs: chronologies and summaries, page-level citations, "human-in-the-loop QA", deduplication; $0.10–$0.35 per page; aimed at insurers, TPAs, IME and defense — [MedLegal AI](https://medicalai.law/blog/best-ai-medical-record-summary-tools-for-law-firms-2026); [CaseBridge](https://casebridge-legal.com/blog/medical-chronology-software-comparison.html)
- DigitalOwl: insurer-focused; acquired by Datavant 2025-10-08; ChartSwap Insights self-serve plan for attorneys — [PitchBook](https://pitchbook.com/profiles/company/433656-55); [MedLegal AI](https://medicalai.law/blog/best-ai-medical-record-summary-tools-for-law-firms-2026)
- Superinsight: structured extraction, timeline views, custom pricing, larger firms; small funding (about $620K per PitchBook) — [CaseBridge](https://casebridge-legal.com/blog/medical-chronology-software-comparison.html); [PitchBook](https://pitchbook.com/profiles/company/534788-65)

**Case management platforms**
- Litify: "LitifyAI Damages Assistant", AI intake qualifier, medical chronologies and "instant demands" (third-party comparisons); quote-only — [search summary](https://thelegalpractice.com/tools/best-ai-case-management-software/)
- SmartAdvocate: "SmartIntelligence" Medical Chronology Generation produces searchable, hyperlinked timelines (third-party review) — [search summary](https://thelegalpractice.com/tools/best-casepeer-alternatives/)
- Clio: a "Clio for Personal Injury" add-on covers medical records, damages, settlements, HIPAA and a BAA. A competitor says chronologies on Clio "depend on third-party integrations rather than native features". Vincent (vLex, acquired by Clio) is research and drafting, with no PI chronology feature found — [Clio pricing guide](https://aitoolsbakery.com/blog/clio-pricing-2026/); [Tavrn](https://www.tavrn.ai/blog/personal-injury-case-management-software); [vLex release notes](https://support.vlex.com/vincent-by-vlex/vincent/whats-new-release-notes-and-updates/product-updates-and-release-notes)
- CASEpeer: PI-built, $79–$160 per user per month; no native AI chronology found; reached through EvenUp, Supio and AI Demand Pro integrations — [search summary](https://medrecords.ai/best/case-management-software-for-lawyers/)
- Smokeball: one review says it doesn't offer this kind of preparation for injury work — [search summary](https://thelegalpractice.com/tools/best-smokeball-alternatives/)

**General legal AI**
- Harvey: general legal AI, 200,000+ lawyers (reported); no PI chronology product found — [aimagazine](https://aimagazine.com/news/how-harveys-legal-ai-agents-hit-us-15-5bn-valuation)
- Darrow: finds class-action opportunities in public data; not medical-record review — [TechCrunch 2023](https://techcrunch.com/2023/09/19/darrow-legal-tech/)
- Thomson Reuters: plays in PI through its Supio partnership and investment rather than its own chronology tool — [Thomson Reuters](https://legal.thomsonreuters.com/blog/thomson-reuters-and-supio-ai-partnership-improves-personal-injury-case-outcomes/)

### Inferences
- Source-linked chronologies are table stakes: EvenUp, Supio, Filevine, ProPlaintiff, Wisedocs, CaseBridge and MedLegal AI all market page or source links.
- Missing records plus treatment gaps (often a 30-day threshold) are shipped by EvenUp, Supio and Filevine (Aug 2026). The plan cannot treat "missing" as a differentiator; at most, a richer missing-record taxonomy (five states) is a refinement.
- Corrections that carry into regeneration exist at Filevine (MedChron uses corrections as context for the next version). The differentiator would have to be stronger: corrections that bind (hard constraints, never silently overwritten) and an audit trail, which no vendor describes.
- The heavyweights (EvenUp, Supio, Eve) sell human expert review as the accuracy guarantee, which supports a per-case price. A software-only, attorney-in-the-loop product has to show trust another way (explainable uncertainty, verification states).
- No vendor found markets a page-quality, OCR or unreadable-page report to the attorney. Wisedocs dedupes, and Filevine splits multi-encounter pages.

### Gaps
- Filevine DepoCopilot, CaseMark, Anytime AI, Painworth, MyCase IQ, Smokeball AI and Casetext CoCounsel PI features: no usable sources found in this pass.
- Whether any vendor shows per-finding confidence or an "unverified" state: no evidence found either way. Demos would be needed.
- Duplicate-bill detection: confirmed only through competitor claims (Supio) and Wisedocs dedupe. EvenUp's "bill reconciliation" scope is unclear.
- Filevine support pages could not be fetched directly; the details rely on search extracts.

## 2. Commoditized vs. unmet blueprint requirements

### Takeaway
Commoditized: upload to source-linked chronology, provider filtering, missing-record and treatment-gap flags, demand drafting, case valuation, and case-management integrations. Partly covered: corrections feeding regeneration (Filevine). No public evidence of any vendor offering: an unreadable-page quality report, explicit per-finding verification states (missing, inconsistent, unverified), explained uncertainty, correction locks that bind across regenerations, or ranked alerts.

### Cited Findings
- Chronology with source pins plus Case Signals for gaps and missing documents (Supio) — [Supio](https://www.supio.com/products/medical-chronologies)
- Missing records, treatment gaps and priors flagged before the demand (EvenUp) — [LawSites](https://www.lawnext.com/2025/12/evenup-launches-medical-management-tool-to-address-treatment-gaps-in-personal-injury-cases.html)
- Corrections used as context in regenerated chronologies, with gaps updated to match; missing-records detection (Filevine, 2026) — [Filevine support](https://support.filevine.com/hc/en-us/articles/57719562317083-MedChron-Review-and-Edit); [Aug 2026 notes](https://support.filevine.com/hc/en-us/articles/54134150636315-August-2026-Release-Notes)
- Integration into existing case management is standard: EvenUp (Litify, SmartAdvocate, Filevine), Supio (SmartAdvocate two-way, MyCase, CASEpeer), Precedent (Clio, SmartAdvocate, Litify), Tavrn (Litify, Clio, Filevine) — [Tavrn](https://www.tavrn.ai/blog/best-ai-demand-letter-service)
- Case management vendors are building it natively (Filevine MedChron, SmartAdvocate SmartIntelligence, LitifyAI) — see section 1.
- A comparison site notes that some firms keep Filevine as the system of record and use EvenUp for demands — [medicalai.law](https://medicalai.law/compare/filevine-vs-evenup)

### Inferences
- A standalone new silo competes against native case-management AI (Filevine, SmartAdvocate, Litify) and integrated specialists. Integration with existing case management is a requirement, not a differentiator.
- The defensible areas appear to be (a) a quality report on unreadable or low-OCR pages, (b) verification-state semantics with explained uncertainty, (c) corrections that are binding constraints with provenance, and (d) alert ranking. These are unmet only in the sense that no public marketing shows them. Hands-on demos of EvenUp, Supio and Filevine are needed to confirm.
- Grounded demand drafting is heavily commoditized (more than nine vendors, $200–$550 per demand), so deferring it is consistent with the market.

### Gaps
- No product documentation found on how vendors handle illegible pages, OCR confidence or conflicting records (for example, two dates for the same event).
- No vendor describes alert prioritisation.

## 3. Known complaints and weaknesses

### Takeaway
Independent user reviews are thin: G2 has too few EvenUp reviews, and Reddit threads did not surface in search. The main independent evidence is the Dec 2024 Business Insider report on EvenUp's reliance on humans and its AI errors. Price opacity is a common theme, and vendors' accuracy claims are unverified.

### Cited Findings
- G2: "not enough reviews for EvenUp for G2 to provide buying insight" — [G2](https://www.g2.com/sellers/evenup)
- BI (Dec 2024): former EvenUp staff described missed injuries, fabricated medical conditions and wrongly recorded visits, and said supervisors told them not to use the AI. BI found no evidence these errors reached final output — [Slashdot summary](https://slashdot.org/story/24/12/13/154228/legal-tech-unicorn-evenup-relied-heavily-on-humans-despite-ai-claims)
- An anonymous Glassdoor review claims demands are "90% drafted by people who have little to no legal background" (one unverified review) — [Glassdoor](https://www.glassdoor.com/Reviews/Employee-Review-EvenUp-E6782155-RVW101247014.htm)
- EvenUp's "99% damages accuracy claim lacks independent verification" (competitor Tavrn) — [Tavrn](https://www.tavrn.ai/blog/best-ai-demand-letter-service)
- Filevine DemandsAI: "steeper learning curve during onboarding" — [Tavrn](https://www.tavrn.ai/blog/best-ai-demand-letter-service)
- Supio frames the paralegal's job as checking that the AI "found the right events and invented nothing" (vendor acknowledges hallucination risk) — [Supio guide](https://www.supio.com/blog/ai-medical-chronologies)
- Cost: EvenUp chronologies are described as costly at scale ($300–$800+ per case) — [CaseBridge](https://casebridge-legal.com/blog/medical-chronology-software-comparison.html). Many vendors hide pricing — [LegalTechMag](https://www.legaltechmag.com/blog/legal-ai-pricing-transparency)

### Inferences
- The accuracy and trust problem is real and acknowledged even by vendors, who answer it with human reviewers. That supports a differentiator built on transparent verification states and attorney-controlled corrections, if accuracy can be shown with evals.

### Gaps
- No Reddit (r/Lawyertalk, r/paralegal) or Capterra review content was retrieved. Complaints about "generic demands" were not found in sources and remain unconfirmed.

## 4. Market signals: funding, valuations, acquisitions (2024–2026)

### Takeaway
Plaintiff-side AI has attracted large capital. EvenUp is over $2B (Oct 2025, $385M raised), Eve is over $1B (Sept 2025), and Supio has raised $91M (Series B, Apr 2025). Harvey is at $15.5B (Sept/Oct 2026) but is not PI-focused. Consolidation is under way: Datavant bought DigitalOwl, Clio bought vLex, and Thomson Reuters and LexisNexis have invested in PI vendors.

### Cited Findings
- EvenUp: Series D $135M at $1B+ (Oct 2024, Bain Capital Ventures) — [Bloomberg](https://www.bloomberg.com/news/articles/2024-10-08/ai-startup-for-personal-injury-law-valued-at-over-1-billion); Series E $150M at $2B+ (2025-10-07, Bessemer; REV/LexisNexis participating), $385M total — [Business Wire](https://www.businesswire.com/news/home/20251007138957/en/EvenUp-Raises-$150M-Series-E-at-$2B-Valuation-to-Redefine-Personal-Injury-Law-and-Level-the-Playing-Field-for-Injury-Victims); [LawSites](https://www.lawnext.com/2025/10/evenup-ai-platform-for-personal-injury-lawyers-raises-150m-at-2b-valuation.html). No 2026 round found.
- Supio: Series A $25M (Aug 2024); Series B $60M (2025-04-30, Sapphire, with Mayfield and Thomson Reuters Ventures), $91M total by the company's count (an aggregator says $85M) — [Supio press](https://www.supio.com/press/supio-announces-60m-series-b-to-accelerate-adoption-of-legal-ai-in-plaintiff-law); [LawSites](https://www.lawnext.com/2025/05/legal-tech-startup-supio-secures-60-million-in-series-b-funding-to-expand-ai-platform-for-personal-injury-law.html). No 2026 round found.
- Eve: Series A $47M (Jan 2025); Series B $103M at $1B+ (2025-09-30, Spark Capital, with a16z, Lightspeed and Menlo) — [Legal IT Insider](https://legaltechnology.com/2025/09/30/plaintiff-legal-ai-startup-eve-raises-103m-series-b-at-a-1bn-valuation/); [Bloomberg](https://www.bloomberg.com/news/articles/2025-09-30/eve-nabs-1-billion-valuation-to-bring-ai-to-lawyers)
- Harvey: $8B (Dec 2025); $200M at $11B (Mar 2026, GIC/Sequoia) — [CNBC](https://www.cnbc.com/2026/03/25/legal-ai-startup-harvey-raises-200-million-at-11-billion-valuation.html); $550M at $15.5B (Sept/Oct 2026, dates conflict) — [ecmsource](https://ecmsource.com/harvey-ai-550m-series-f-15-5b-valuation-september-2026/); [aimagazine](https://aimagazine.com/news/how-harveys-legal-ai-agents-hit-us-15-5bn-valuation)
- Acquisitions: Datavant acquired DigitalOwl (2025-10-08) — [PitchBook](https://pitchbook.com/profiles/company/433656-55). Harvey acquired Guardrails AI, reported as its fourth acquisition of 2026 — [aimagazine](https://aimagazine.com/news/how-harveys-legal-ai-agents-hit-us-15-5bn-valuation). Clio owns vLex/Vincent and embeds Vincent in Clio Operate (GA Nov 2026) — [LegalTech.ca](https://legaltech.ca/2026/08/31/clio-embeds-vincent-in-operate-to-bring-matter-aware-ai-to-big-law/)
- Smaller: Wisedocs Series A CAD 12.7M (Jan 2024); Darrow $35M Series B (2023), about $60M total; Superinsight about $620K — [search summary of PitchBook/Crunchbase](https://www.crunchbase.com/organization/superinsight); [TechCrunch](https://techcrunch.com/2023/09/19/darrow-legal-tech/)

### Inferences
- Three PI-focused players with over $500M combined raised, plus case-management incumbents shipping native AI, make "sourced chronology plus demand" a crowded, well-capitalised category. A new entrant needs a sharp wedge (verification transparency, binding corrections, quality reporting) or a distribution advantage (living inside existing case management).

### Gaps
- Filevine's latest funding, Litify funding, and any PI-specific acquisitions in 2026 were not found.
- Market share data: none found. EvenUp's 10,000 cases a week is the only volume figure, and it is self-reported.
