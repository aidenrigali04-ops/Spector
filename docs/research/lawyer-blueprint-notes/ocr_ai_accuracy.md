# OCR and AI accuracy for source-linked medical chronologies (fact check, as of 2026-12-13)

Scope note: about 20 searches and fetches. Most leaderboard numbers come from aggregator sites and search snippets, not primary tables. Dates are flagged. "Vendor" means self-reported by the company that sells the product.

## 1. OCR accuracy on faxes, low-res scans, handwriting, tables and medical bills: traditional OCR vs. VLMs vs. new OCR models

### Takeaway
On clean-to-moderately-degraded printed documents, VLM-based parsers now clearly beat classic pipeline OCR on public benchmarks. No independent benchmark found measures faxed medical records, clinician handwriting at scale, or UB-04/CMS-1500 forms, so any accuracy claim for those inputs has to be measured on Spector's own labeled set. VLMs have a distinct failure mode: on degraded input they produce fluent but wrong text, where classic OCR produces visible garbage.

### Cited Findings
- OmniDocBench (opendatalab) is now at v1.7 (updated 2026-04-30). v1.6 changed the evaluation code (Multi-Granularity Adaptive Matching) and the overall-score formula, so v1.5 numbers are not comparable with current ones. — [OmniDocBench README](https://raw.githubusercontent.com/opendatalab/OmniDocBench/main/README.md)
- OmniDocBench v1.5 overall = ((1 − text edit distance)×100 + table TEDS + formula CDM)/3. Snapshot (aggregator rows imported 2026-05-28): PaddleOCR-VL-1.5 85.59 overall, text edit distance 0.093; MinerU2-VLM 85.56, text edit 0.078; MinerU2-pipeline 75.51, text edit 0.209. — [benchmarklist OmniDocBench 1.5](https://benchmarklist.com/benchmarks/omnidocbench_1_5/); [Logics-Parsing-Omni tech report, arXiv 2603.09677](https://arxiv.org/pdf/2603.09677)
- In the same comparison, pipeline tools (Marker-1.8.2: 71.3 overall, text edit 0.206) have roughly 2–3× the text edit distance of VLM parsers (about 0.08). — [arXiv 2603.09677](https://arxiv.org/pdf/2603.09677)
- PaddleOCR-VL-1.5's own paper claims "94.5%" SOTA on OmniDocBench v1.5. That does not match the 85.59 leaderboard figure, and the gap is unexplained. Treat it as a vendor/author claim. — [search summary of PaddleOCR-VL-1.5 paper via OmniDocBench sources](https://arxiv.org/html/2601.21957v2)
- A 2026 audit paper on OmniDocBench argues that leaderboard credibility decays over time. It also reports that under digital and real degradation, pipeline specialists lose more points than general VLMs, which reverses some rankings. — [arXiv 2605.07492](https://arxiv.org/html/2605.07492)
- olmOCR-Bench (Ai2): 1,403 PDFs, 7,010 pass/fail unit tests, English only. — [IDP leaderboard olmOCR page](https://idp-leaderboard-frontend-six.vercel.app/benchmarks/olmocr)
- olmOCR-Bench numbers conflict across aggregators. One snapshot puts Chandra-OCR-2 (Datalab) at 85.9%. Nanonets' IDP board lists GPT-5.4 at 81.0 and Gemini-3-Pro at 77.7 in its olmOCR column. Another table shows GPT-5.2 at 68.7 and Gemini-3-Pro at 67.7. No authoritative Mistral OCR row was found. — [IDP leaderboard](https://idp-leaderboard-frontend-six.vercel.app/benchmarks/olmocr); [Nanonets IDP leaderboard](https://benchmarking.nanonets.com/); [invoicedataextraction OCR benchmarks](https://invoicedataextraction.com/blog/ocr-benchmarks)
- Mistral OCR 3 is reported at 79.75 on an unspecified benchmark, and Mistral OCR at 85.66 on OmniDocBench v1.6 (aggregators). — [Codesota](https://www.codesota.com/ocr/best-for-multilingual)
- Hallucination on degraded input: KIE-HVQA (NeurIPS 2025) is described as the first benchmark built for OCR hallucination in degraded documents (ID cards, invoices, **prescriptions**, with pixel-level reliability labels). The authors say existing OCR benchmarks "neglect" hallucinations and misrecognition caused by degradation. Their fine-tuned Qwen2.5-VL-7B scores about 28 points (absolute) higher than GPT-4o on hallucination-free accuracy, which means GPT-4o hallucinated substantially on degraded fields. — [Seeing is Believing?, arXiv 2506.20168](https://arxiv.org/html/2506.20168v2)
- A 2026 study of VLM OCR on historical documents ("When Low CER is Not Enough") argues that benchmark gains may partly reflect models exploiting linguistic regularities rather than faithfully reading visually ambiguous text. Read at abstract level only. — [arXiv 2607.24077](https://arxiv.org/pdf/2607.24077)
- Anthropic's own docs: "Claude might hallucinate or make mistakes when interpreting low-quality, rotated, or very small images under 200 pixels." Downscaling and heavy JPEG compression can make text illegible. — [Claude Vision docs](https://platform.claude.com/docs/en/build-with-claude/vision)
- Clinician handwriting: MIRAGE (Indian handwritten prescriptions, 2024) compares Gemini 1.5 Pro and GPT-4o without fine-tuning (scores about 5.5 vs. 7.6 on a metric the snippet does not identify). Its fine-tuned approach reaches 82% accuracy on medication name and dosage extraction. So roughly 1 in 5 handwritten medication entries was wrong even after task-specific tuning. — [MIRAGE, arXiv 2410.09729](https://arxiv.org/html/2410.09729v2)
- RxScribe Bench (2026) evaluates VLMs on Indian outpatient prescriptions. A snippet says GPT-5.6 was the most accurate but the slowest and most expensive. No error rates were retrieved. — [arXiv 2609.13280](https://arxiv.org/pdf/2609.13280)
- Historical (non-clinical) handwriting: LLMs reached 5.7–7% CER on 18th/19th-century English documents. — [arXiv 2411.03340](https://arxiv.org/html/2411.03340)

### Inferences
- VLM parsers (Gemini, GPT, Claude, Mistral OCR, PaddleOCR-VL, MinerU-VLM, Chandra) are the right default for printed and typed pages. Classic OCR (Tesseract, Textract DetectText) is still useful as a cheap second reader: when two engines disagree, flag the page.
- Expect clinician handwriting and low-DPI faxes to be the main error sources. A realistic expectation is high single-digit to double-digit CER, and 10–20%+ field errors on handwritten medication entries.
- Because VLM errors on degraded input look fluent, a cross-check (two engines, or a VLM plus classic OCR confidence) is more defensible than trusting a single VLM transcript.
- Benchmark rank is unstable across versions and aggregators. Cite a leaderboard only with its version and date.

### Gaps
- No public benchmark was found for faxed medical records, UB-04/CMS-1500 claim forms, or itemized hospital bills. FUNSD/CORD/IAM results for 2025–2026 frontier VLMs were not retrieved in this pass.
- No independent head-to-head CER for ABBYY, Azure Document Intelligence or Google Document AI vs. VLMs on degraded scans was retrieved.
- No measured page-skipping rate was found. Page skipping and truncation on long multi-page VLM calls is widely reported anecdotally, but I found no citable rate. Per-page processing with page-count reconciliation avoids the issue by design.

## 2. Can models flag their own unreadable pages? Is ≥98% unreadable-page recall plausible?

### Takeaway
I found no study that measures how well OCR engines or VLMs detect their own unreadable pages, so ≥98% recall is an unvalidated target, not an established capability. The evidence that does exist (KIE-HVQA, medical calibration work) shows VLMs tend to answer rather than abstain on degraded input. A 98% recall bar is plausible only if flagging uses signals beyond the model's self-report (engine disagreement, OCR word confidences, image-quality metrics, low text yield) and is tuned on a labeled set of bad pages.

### Cited Findings
- KIE-HVQA was created because models produce hallucinated content on degraded regions instead of acknowledging they cannot read them. Training for abstention on unreliable regions improved hallucination-free accuracy by about 28 points over GPT-4o. Off-the-shelf models do not reliably abstain. — [arXiv 2506.20168](https://arxiv.org/html/2506.20168v2)
- Medical VLMs "often exhibit overconfidence". Fine-tuning on radiology data improves accuracy while often degrading calibration. — [arXiv 2604.02543](https://arxiv.org/pdf/2604.02543)
- Classic OCR engines (Textract, Azure, Google) return per-word/line confidence scores. Textract's per-page pricing covers these APIs. — [AWS Textract pricing](https://aws.amazon.com/textract/pricing/) (confidence fields are standard API output; calibration not evaluated in sources found)

### Inferences
- "12 flagged pages" beats silent errors only if the flags actually catch the bad pages. The gate should be measured on a seeded set of degraded pages (low-DPI faxes, skewed scans, handwriting, blank or cut-off pages), reporting recall with a confidence interval. At 98%, the test set needs a few hundred bad pages, or the interval is too wide to tell 98% from 93%.
- Flagging false positives cost attorney time but are safe, so the threshold can be set conservatively.

### Gaps
- No published recall or precision for "page is unreadable" detection by any OCR vendor or VLM.
- No study found on whether Textract/Azure/Google word confidences are calibrated on medical faxes.

## 3. LLM accuracy on medical record summarization and chronology extraction, plus legal-industry benchmarks

### Takeaway
On short, single-document clinical summaries, adapted LLMs match or beat physicians (Nature Medicine 2024). On longer, multi-document records, studies consistently find omissions are the dominant error (about 25% of summaries), followed by inaccuracies (about 20%), with outright fabrication rare (about 2%). Timeline benchmarks on case reports put the best models at about 0.84–0.87 on event coverage and ordering. Legal research AI tools hallucinated in 17%+ of queries in the peer-reviewed Stanford study. The newer, vendor-participation Vals benchmark shows AI tools at 79–81% accuracy vs. lawyers at 71%.

### Cited Findings
- Van Veen et al., Nature Medicine 30:1134–1142 (Feb 2024): eight LLMs on four tasks (radiology reports, patient questions, progress notes, dialogue), reader study with 10 physicians. Best adapted LLM summaries were judged equivalent (45%) or superior (36%) to medical experts' summaries. The best model produced fewer fabrications than the experts. These are short inputs, not 500-page records. — [PMC11479659](https://pmc.ncbi.nlm.nih.gov/articles/PMC11479659); [Nature Medicine](https://www.nature.com/articles/s41591-024-02855-5.pdf)
- Prospective QI pilot (Gemini 2.5 Pro, AI hospital-course summaries, Aug–Oct 2025, 100 summaries, physician review): omissions in 25%, inaccuracies in 20%, hallucinations in 2%. — [PubMed 42101844](https://pubmed.ncbi.nlm.nih.gov/42101844/)
- npj Digital Medicine (May 2025, doi 10.1038/s41746-025-01670-7): a clinical safety and hallucination framework (CREOLA) with an error taxonomy separating hallucinations (content absent from the source) from omissions. 12,999 clinical-note sentences were manually labeled. The setting is note generation from transcripts. — [PMC12075489](https://pmc.ncbi.nlm.nih.gov/articles/PMC12075489/)
- ROUGE and BERTScore do not correlate with omission counts (MED-OMIT, ML4H 2024), so automated text-similarity metrics cannot gate completeness. — [arXiv 2311.08303](https://arxiv.org/pdf/2311.08303)
- A pilot study found neither automatic metrics nor LLM-as-judge reliably detect factual errors and hallucinations in medical summaries. — [PMC12786185](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC12786185/)
- Timeline extraction from case reports (2026): the top model (GPT-5) scored about 0.87 event coverage and about 0.84 temporal sequencing against expert gold standards. — [arXiv 2604.06197](https://arxiv.org/html/2604.06197)
- TIMER benchmark: existing longitudinal-EHR benchmarks have a recency bias (they mostly test recent notes). Temporal reasoning across a long record is a known weak spot. — [arXiv 2503.04176](https://arxiv.org/html/2503.04176)
- CliniCIRCA (patient journeys from EHR narratives): the LLM judge found 602 temporal errors vs. 608 found by humans, but it systematically missed some categories (e.g., pre-admission medications). Arxiv ID unusual, verify before citing. — [arXiv 2609.19585](https://arxiv.org/pdf/2609.19585)
- Stanford RegLab/HAI "Hallucination-Free?": Magesh, Surani, Dahl, Suzgun, Manning & Ho, 22 J. Empirical Legal Stud. 216 (2025). Lexis+ AI, Westlaw AI-Assisted Research and Ask Practical Law AI each hallucinate between 17% and about a third of the time. Stanford HAI's coverage says Westlaw hallucinated in more than 34% of queries. Check the journal text before quoting "33%" vs. "34%". They were better than GPT-4, but vendors' "hallucination-free" claims were overstated. Vendors disputed the methodology. — [Stanford Law publication page](https://law.stanford.edu/publications/hallucination-free-assessing-the-reliability-of-leading-ai-legal-research-tools); [Stanford HAI](https://hai.stanford.edu/news/ai-trial-legal-models-hallucinate-1-out-6-queries); [author PDF](https://nlp.stanford.edu/~manning/papers/Magesh-Hallucination%E2%80%90Free-2025.pdf)
- Vals Legal AI Report (VLAIR), legal research, Oct 2025: accuracy for Counsel Stack 81%, Alexi 80%, Midpage 79%, vs. a lawyer baseline of 71%. Several major vendors did not participate, and one participant withheld its results. — [LawNext](https://www.lawnext.com/2025/10/vals-ais-latest-benchmark-finds-legal-and-general-ai-now-outperform-lawyers-in-legal-research-accuracy.html); [Vals VLAIR](https://www.vals.ai/industry-reports/vlair-10-14-25); [Artificial Lawyer](https://www.artificiallawyer.com/2025/10/vals-legal-ai-research-eval-the-aftermath/)
- VLAIR Feb 2025 (first report, seven tasks): AI tools beat the lawyer baseline on document analysis, information retrieval and data extraction. Lawyers won on EDGAR research (70.1%) and redlining (79.7%). — [LawNext Feb 2025](https://www.lawnext.com/2025/02/legal-ai-tools-show-promise-in-first-of-its-kind-benchmark-study-with-harvey-and-cocounsel-leading-the-pack.html)

### Inferences
- For chronologies, omissions (missed encounters) and date/provider mix-ups are the risks to measure, more than invented events. The plan's quality bars should report encounter recall and date accuracy separately from hallucination rate.
- LLM-as-judge and ROUGE cannot be the sole gate. Human-labeled gold chronologies are needed.
- No 2026 VLAIR report was found. The October 2025 report is the latest located.

### Gaps
- No peer-reviewed study found on AI medical chronologies for litigation (personal injury / med-mal), and no independent benchmark of commercial med-chron vendors (EvenUp, Supio, etc.).
- No study found that measures encounter-level recall on 500+ page scanned records end to end (OCR plus extraction).

## 4. Citation and grounding accuracy: is "100% of citations support their finding" realistic?

### Takeaway
No published system achieves 100% citation support. Medical citation studies find about 30% of individual statements unsupported even for the best web-search model. Anthropic's Citations feature guarantees the cited span exists verbatim in the source, which removes fabricated quotes, but not that the span actually supports the claim. 100% is realistic only as a gate on an automated-plus-human-checked eval set (every displayed citation verified, failures blocked or flagged), not as a raw model property.

### Cited Findings
- SourceCheckup (Wu et al., Nature Communications 16:3615, Apr 2025): even GPT-4o with web search leaves about 30% of individual statements unsupported, and nearly half of responses are not fully supported by their cited sources. The automated checker agreed 88% with a three-physician consensus. — [PMC12003634](https://pmc.ncbi.nlm.nih.gov/articles/PMC12003634/)
- An earlier preprint by the same authors (Feb 2024, seven models): 50–90% of responses were not fully supported, and some were contradicted, by their cited sources. — [arXiv 2402.02008](https://arxiv.org/abs/2402.02008)
- Anthropic Citations API (Jan 2025, vendor): up to 15% better recall accuracy than prompt-based citation approaches in Anthropic's internal evals. Customer Endex reported source hallucinations and formatting issues going from 10% to 0% (single customer, self-reported). Citations return exact text spans from the supplied documents. — [Anthropic announcement](https://claude.com/blog/introducing-citations-api)
- Lexis argued its linked citations are "hallucination-free". The Stanford study's response is that a real, existing citation can still fail to support the stated proposition, so existence is not support. — [Stanford HAI](https://hai.stanford.edu/news/ai-trial-legal-models-hallucinate-1-out-6-queries)

### Inferences
- Split the gate into two parts. (a) "Every citation resolves to a real page and span": 100% is achievable deterministically. (b) "Every citation supports its finding": measure it against human labels, block or flag the rest, and expect raw model support well below 100% (single digits to about 30% unsupported in the literature).
- Since the automated support checker agreed with physicians only 88% of the time, a "100% support" claim checked only by an LLM judge would not hold up. It needs human-labeled samples.

### Gaps
- No independent benchmark of Anthropic Citations' support precision on medical records or scanned OCR text.
- No study found on citation accuracy when the source is OCR output with errors, which matters because spans can be quoted verbatim from a misread page.

## 5. LLM confidence calibration: when is a score meaningful?

### Takeaway
The research backs the plan's position. Raw LLM self-reported confidence is generally overconfident, and especially so in medicine. A score becomes meaningful only after calibration against labeled outcomes in the target domain (temperature/Platt-style recalibration, consistency methods, or trained verbalized confidence), with performance that varies by dataset.

### Cited Findings
- Medical LLMs and VLMs "often exhibit overconfidence". There is an accuracy–reliability mismatch in pathology VQA, and radiology fine-tuning improves accuracy while degrading calibration. — [arXiv 2604.02543](https://arxiv.org/pdf/2604.02543)
- MedConf (Jan 2026) evaluated 27 confidence-estimation methods on multi-turn medical consultations. Medical data amplifies the weaknesses of token-level and consistency-level methods, and which method works best depends on the dataset. — [arXiv 2601.15645](https://arxiv.org/html/2601.15645v1)
- ConfTuner (NeurIPS 2025): standard LLMs give confident wrong answers (e.g., in diagnosis). Fine-tuning can produce calibrated verbalized confidence, and the method can be transferred to black-box models like GPT-4o. — [arXiv 2508.18847](https://arxiv.org/html/2508.18847v1)
- ConRad (2026): RL fine-tuning of medical LVLMs to output calibrated verbalized confidence with radiology reports gave substantial calibration gains on MIMIC-CXR. That calibration is trained, not native. — [arXiv 2603.29492](https://arxiv.org/html/2603.29492)
- Prompting and aggregation strategies improve medical-domain calibration over naive self-report. — [arXiv 2409.03225](https://arxiv.org/pdf/2409.03225)

### Inferences
- If Spector shows any score, it should be fitted on its own labeled eval set and reported with a reliability diagram or ECE. Otherwise, show categorical flags with stated reasons ("handwritten; engines disagree"), as the plan suggests.

### Gaps
- No ECE figures were retrieved for frontier API models (Claude, GPT, Gemini) on extraction or OCR tasks.

## 6. Cost and processing time for a 500-page record

### Takeaway
Plain OCR of 500 pages costs under $1 at the big clouds, about $1–2 with Mistral OCR, and about $30+ if Textract forms and tables are used on every page. Sending every page as an image to a frontier VLM costs roughly $1–10+ in input tokens depending on model and resolution, before output and reasoning tokens. OCR cost is small next to the LLM extraction and verification passes and human review.

### Cited Findings
- AWS Textract (US West Oregon examples, first 1M pages/month): Detect Document Text $0.0015/page; Analyze Document Tables $0.015; Forms $0.05; Queries $0.015; Signatures $0.0035; Analyze Expense $0.01. 500 pages: about $0.75 for text only; about $32.50 for forms plus tables. — [AWS Textract pricing](https://aws.amazon.com/textract/pricing/)
- Azure Document Intelligence Read: reported $1.50 per 1,000 pages (first 1M/month), $0.60 after. Custom extraction about $30 per 1,000. Google Document AI Enterprise OCR: first 1,000 free, then $1.50 per 1,000, $0.60 above 5M. Third-party compilations, not verified on vendor pages in this pass. — [leanopstech OCR pricing comparison](https://leanopstech.com/blog/ocr-api-pricing-per-page/); [aiproductivity document AI cost comparison](https://aiproductivity.ai/blog/document-ai-cost-comparison/)
- Mistral: OCR 4.1 reported at $4 per 1,000 pages ($2 with the 50% batch discount), Document AI at $5 per 1,000. Older OCR 25.05 / OCR 3 were $1–2 per 1,000. Sources mix versions; Mistral's pricing page was not fetched directly. 500 pages: about $1–2. — [Mistral pricing](https://mistral.ai/pricing/api/); [Activepieces Mistral OCR pricing 2026](https://www.activepieces.com/blog/mistral-ocr-pricing-2026-cost-per-1000-pages); [Mistral OCR 3 model doc](https://docs.mistral.ai/models/ocr-3-25-12)
- Claude vision (official docs, current): an image costs ⌈width/28⌉×⌈height/28⌉ visual tokens. Claude 4.7+ models use a high-resolution tier (max long edge 2,576 px, max 4,784 tokens/image). Other models use 1,568 px / 1,568 tokens. The docs' examples: a 1000×1000 image costs about $1.30 per 1,000 images on Haiku 4.5 ($1/M input), and about $5.18 per 1,000 on Opus 5.5 ($4/M input, high-res). Up to 600 images per request, 128 MB request limit. — [Claude Vision docs](https://platform.claude.com/docs/en/build-with-claude/vision)
- Derived estimate (my arithmetic from the formula above): a letter page at 200 DPI (1700×2200 px) is about 61×79 = 4,819 patches, so it is capped at about 4,784 tokens on the high-res tier. 500 pages ≈ 2.4M input tokens ≈ $9.60 on Opus 5.5 input alone. On the standard tier (≤1,568 tokens/page), 500 pages ≈ 0.78M tokens ≈ $0.78 on Haiku 4.5. That excludes output (transcripts, roughly 300–800 tokens/page), thinking, and repeat passes. Standard-tier downscaling of a full page to a 1,568 px long edge may hurt small print and handwriting. — derived from [Claude Vision docs](https://platform.claude.com/docs/en/build-with-claude/vision)

### Inferences
- A practical pipeline costs about $1–2 for OCR (cheap engine plus Mistral/VLM on flagged pages), about $5–25 for frontier-model extraction and citation checks, depending on passes and output length, per 500-page record. That is a rough range, not measured.
- Cost does not argue against a second OCR engine as a cross-check, which supports the plan's flag-over-silent-error stance.

### Gaps
- No primary-source throughput or latency figures (pages per minute) were found for any of the APIs. Processing time for 500 pages could not be sourced. Async/batch APIs (Textract async, Mistral batch, Anthropic Message Batches) trade latency (up to hours or 24h for batch) for cost, but no figure was retrieved.
- Output-token prices for Opus 5.5 and other current models were not retrieved, so full VLM cost per page is incomplete.
- Azure and Google prices are from third-party compilations, not vendor pages.
