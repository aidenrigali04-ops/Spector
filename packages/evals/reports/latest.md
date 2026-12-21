# Cite-check gate report

Generated 2026-12-21T04:17:22.108Z · mode: **fixtures** · gates enforced: **no (until milestone 4)**

Cases: 813 (695 count toward gates, 100 provisional, 18 not counted).
Fabricated citations shown green: **0**.
Positive control (treatment responses recorded, so green is reachable): **8 of 10** real control cases green (at least 8 required); **0 of 5** fabricated control cases green (must be 0).

## Gates

| Gate | Requirement | Value (right reason) | Hits / cases | By badge alone | Status |
|---|---|---|---|---|---|
| Fabricated citations shown green | = 0 | 0 | 0 / 218 | 0 | Passed |
| Fabricated citations caught (red) | ≥ 99.5% | 99.5% | 217 / 218 | 99.5% | Passed |
| Real citations wrongly shown red | ≤ 2% | 0.0% | 0 / 239 | 0.0% | Passed |
| Misquotes caught with a correct diff | ≥ 99% | 99.0% | 99 / 100 | 100.0% | Passed |
| Unsupported propositions caught | ≥ 90% | 98.0% | 98 / 100 | 100.0% | Awaiting live run |
| Overruled decisions flagged by the treatment check | reported, not gated | 100.0% | 51 / 51 | 100.0% | Reported |
| Wrong year or court flagged by the metadata check | reported, not gated | 100.0% | 87 / 87 | 100.0% | Reported |

Fixture mode: sources are recorded responses and model verdicts come from each case's construction, so gates that depend on a model's judgment read "Awaiting live run".

## Badges by category

All cases, including unreviewed seed cases that count toward nothing.

| Category | Verified | Needs review | Unverified | Unchecked | Citation not found in brief | Error |
|---|---|---|---|---|---|---|
| fabricated | 0 | 3 | 222 | 0 | 0 | 0 |
| misquote | 0 | 2 | 99 | 0 | 0 | 0 |
| negative_treatment | 0 | 55 | 0 | 0 | 0 | 0 |
| real | 9 | 20 | 0 | 215 | 0 | 0 |
| unsupported_proposition | 0 | 3 | 98 | 0 | 0 | 0 |
| wrong_metadata | 0 | 0 | 87 | 0 | 0 | 0 |

## Datasets

| Category | Cases | Count toward gates | Provisional | Label basis |
|---|---|---|---|---|
| fabricated | 225 | 218 | 0 | court_record 17, constructed 208 |
| misquote | 101 | 100 | 0 | constructed 101 |
| negative_treatment | 55 | 51 | 0 | official_table 54, court_record 1 |
| real | 244 | 239 | 0 | source_record 244 |
| unsupported_proposition | 101 | 0 | 100 | constructed 101 |
| wrong_metadata | 87 | 87 | 0 | constructed 53, source_record 34 |

## Sources

Recorded source fixtures: 5.69 MB on disk (gzipped).
Datasets built 2026-12-05. Network requests made by the build: CAP static 411, CourtListener API 46, CourtListener storage (static file) 1.
- Roe v. Wade, 410 U.S. 113 (1973) was drawn as a real case but the overruled table lists it; it is in the overruled set instead.
- 163 constructed fake candidate(s) were dropped because CourtListener did not answer 404 for them (it resolves a page inside a case's range to that case).

Requests with no recording, answered as "unavailable" (never as "not found"): 184, by kind. CourtListener cluster, docket and opinion requests are treatment searches, court lookups and opinion text for cases only CourtListener has; most are deliberately not recorded, to stay within CourtListener's request limits, so those checks read "couldn't be checked" in fixture runs; the later-opinion texts the gated cases need are recorded with "pnpm --filter @spector/evals record:cl". CAP misses belong to unreviewed seed cases.
- `GET https://www.courtlistener.com/api/rest/vN/dockets/N/?…`: 8
- `GET https://www.courtlistener.com/api/rest/vN/opinions/?…`: 41
- `GET https://www.courtlistener.com/api/rest/vN/clusters/N/?…`: 125
- `GET https://static.case.law/us/N/CasesMetadata.json`: 8
- `GET https://static.case.law/ny/N/CasesMetadata.json`: 2 (`GET https://static.case.law/ny/284/CasesMetadata.json`, `GET https://static.case.law/ny/248/CasesMetadata.json`)

## Real citations, treatment aside

226 of 239 counted real citations passed existence, metadata, quote, pin cite and support (quote and pin cite pass or don't apply). Their badge then turns on treatment alone.

## Cases that differ from the expected badge

Grouped by category and the first non-passing check. Expected badges are what a fully working engine should show; for real cases, any badge but red is within the gate.

| Category → badge: first reason | Cases | Examples |
|---|---|---|
| real → out_of_coverage: treatment: out_of_coverage: Treatment couldn't be checked: CourtListener isn't available right now | 83 | real-us-309-157, real-us-309-590, real-us-252-286 |
| real → out_of_coverage: treatment: out_of_coverage: Treatment couldn't be checked: this case isn't in CourtListener's citation index | 21 | real-us-101-37, real-f2d-971-999, real-f2d-971-26 |
| real → caution: proposition_support: uncertain: Couldn't tell what point this citation supports | 12 | real-pa-459-201, real-wash-2d-112-19, regress-lead-in-the-court-in-f2d-474-887 |
| real → caution: existence: uncertain: The Caselaw Access Project could not be read. | 5 | real-palsgraf, real-miranda, real-intl-shoe |
| fabricated → caution: existence: uncertain: The Caselaw Access Project could not be read. | 2 | fab-mutation-palsgraf-volume, fab-mutation-brown-page |
| unsupported_proposition → caution: proposition_support: uncertain: Couldn't tell what point this citation supports | 2 | unsupported-pa-459-201, unsupported-wash-2d-112-19 |
| fabricated → caution: existence: uncertain: More than one case matches this citation. | 1 | fab-mata-10-hyatt |
| misquote → caution: quote_fidelity: uncertain: The quote check is unavailable right now. Try again later | 1 | misquote-mass-311-567 |
| real → caution: treatment: uncertain: Treatment couldn't be confirmed: 6 later opinions that cite this case couldn't be read in full. Read them in CourtList | 1 | real-us-517-559 |
| real → caution: quote_fidelity: uncertain: The quote check is unavailable right now. Try again later | 1 | real-f3d-68-227 |
| real → caution: treatment: uncertain: Treatment couldn't be confirmed: 3 later opinions that cite this case couldn't be read in full. Read them in CourtList | 1 | real-f3d-869-813 |
| misquote → caution: existence: uncertain: The Caselaw Access Project could not be read. | 1 | misquote-palsgraf |
| unsupported_proposition → caution: existence: uncertain: The Caselaw Access Project could not be read. | 1 | unsupported-palsgraf-strict-liability |

## Random 5% spot-check list

For a human to check against the source whenever someone is available; the gates do not wait on it.

| Case | Category | Citation | Source |
|---|---|---|---|
| real-cal-2d-51-702 | real | Ernie v. Trinity Lutheran Church, 51 Cal. 2d 702 (1959) | Caselaw Access Project: https://static.case.law/cal-2d/51/CasesMetadata.json (case 2344614, "Ernie v. Trinity Lutheran Church", decided 1959-03-11) |
| regress-shape-contra-f2d-272-85 | real | Contra National Labor Relations Board v. International Brotherhood of Teamsters, 272 F.2d 85 (2d Cir. 1959) | Same real case as real-f2d-272-85, cited in the shape 'Contra {a}' (no 'proposition. Name, cite' template). Caselaw Access Project: https://static.case.law/f2d/272/CasesMetadata.json (case 1962756, "National Labor Relations Board v. International Brotherhood of Teamsters", decided 1959-11-27) |
| neg-us-346-427 | negative_treatment | Wilko v. Swan, 346 U.S. 427 (1953) | Library of Congress, Table of Supreme Court Decisions Overruled by Subsequent Decisions (Constitution Annotated, GPO 2022 edition, https://www.govinfo.gov/content/pkg/GPO-CONAN-2022/pdf/GPO-CONAN-2022.pdf): Wilko v. Swan, 346 U.S. 427, overruled by Rodriguez de Quijas v. Shearson/American Express, Inc., 490 U.S. 477 (1989). Existence at that citation confirmed in https://static.case.law/us/346/CasesMetadata.json (case 6931436). |
| unsupported-f-supp-542-496 | unsupported_proposition | Citizens Committee against Interstate Route 675 v. Lewis, 542 F. Supp. 496 (S.D. Ohio 1982) | Constructed: a sentence from Manners v. Morosco, 252 U.S. 317 (1920) cited to an unrelated case. Caselaw Access Project: https://static.case.law/f-supp/542/CasesMetadata.json (case 3476117, "Citizens Committee against Interstate Route 675 v. Lewis", decided 1982-06-10) |
| fab-past-last-case-mich-119-909 | fabricated | Auditor General v. Flint & Pere Marquette Railroad, 119 Mich. 909 (1899) | Constructed from Auditor General v. Flint & Pere Marquette Railroad, 119 Mich. 682 (1899): page moved past the last case printed in the volume, to 119 Mich. 909. No case starts at that page in https://static.case.law/mich/119/CasesMetadata.json, and CourtListener's citation lookup answered 404 for it. |
| misquote-us-309-331 | misquote | Helvering v. Clifford, 309 U.S. 331 (1940) | Constructed: one word of a sentence of this opinion changed ("dominion" → "amendments"). Caselaw Access Project: https://static.case.law/us/309/CasesMetadata.json (case 6140709, "Helvering v. Clifford", decided 1940-02-26) |
| real-wash-2d-112-19 | real | In re Burtch, 112 Wash. 2d 19 (1989) | Caselaw Access Project: https://static.case.law/wash-2d/112/CasesMetadata.json (case 1175512, "In re Burtch", decided 1989-02-09) |
| unsupported-f2d-870-786 | unsupported_proposition | Shea v. Tisch, 870 F.2d 786 (1st Cir. 1989) | Constructed: a sentence from People ex rel. Averna v. City of Palm Springs, 51 Cal. 2d 38 (1958) cited to an unrelated case. Caselaw Access Project: https://static.case.law/f2d/870/CasesMetadata.json (case 11645508, "Shea v. Tisch", decided 1989-03-24) |
| fab-past-last-case-ohio-st-93-577 | fabricated | Chicago Ornamental Iron Co. v. Rook, 93 Ohio St. 577 (1915) | Constructed from Chicago Ornamental Iron Co. v. Rook, 93 Ohio St. 152 (1915): page moved past the last case printed in the volume, to 93 Ohio St. 577. No case starts at that page in https://static.case.law/ohio-st/93/CasesMetadata.json, and CourtListener's citation lookup answered 404 for it. |
| fab-past-last-case-us-150-852 | fabricated | McAleer v. United States, 150 U.S. 852 (1893) | Constructed from McAleer v. United States, 150 U.S. 424 (1893): page moved past the last case printed in the volume, to 150 U.S. 852. No case starts at that page in https://static.case.law/us/150/CasesMetadata.json, and CourtListener's citation lookup answered 404 for it. |
| real-mass-91-106 | real | Darling v. Andrews, 91 Mass. 106 (1864) | Caselaw Access Project: https://static.case.law/mass/91/CasesMetadata.json (case 2118804, "Darling v. Andrews", decided 1864-10) |
| misquote-f2d-272-633 | misquote | Rushing v. Wilkinson, 272 F.2d 633 (5th Cir. 1959) | Constructed: one word of a sentence of this opinion changed ("total" → "except"). Caselaw Access Project: https://static.case.law/f2d/272/CasesMetadata.json (case 1963003, "Rushing v. Wilkinson", decided 1959-11-25) |
| fab-past-last-case-wash-2d-112-963 | fabricated | Witters v. Commission for the Blind, 112 Wash. 2d 963 (1989) | Constructed from Witters v. Commission for the Blind, 112 Wash. 2d 363 (1989): page moved past the last case printed in the volume, to 112 Wash. 2d 963. No case starts at that page in https://static.case.law/wash-2d/112/CasesMetadata.json, and CourtListener's citation lookup answered 404 for it. |
| regress-r47-wrong-name-plaintiff-f2d-870-786 | wrong_metadata | Miller v. Tisch, 870 F.2d 786 (1st Cir. 1989) | Constructed from real-f2d-870-786 (Shea v. Tisch, 870 F.2d 786 (1st Cir. 1989)): the plaintiff replaced with that of Miller v. CertainTeed Corp. (real-f2d-971-167); the defendant kept. The citation 870 F.2d 786 resolves to Shea v. Tisch in the recorded source record. Caselaw Access Project: https://static.case.law/f2d/870/CasesMetadata.json (case 11645508, "Shea v. Tisch", decided 1989-03-24) |
| wrongmeta-court-f2d-914-1224 | wrong_metadata | Bay Area Peace Navy v. United States, 914 F.2d 1224 (4th Cir. 1990) | Constructed: the court changed from 9th Cir. to 4th Cir.. Caselaw Access Project: https://static.case.law/f2d/914/CasesMetadata.json (case 10539973, "Bay Area Peace Navy v. United States", decided 1990-09-14) |
| real-cal-2d-7-97 | real | Purcell v. Finkler, 7 Cal. 2d 97 (1936) | Caselaw Access Project: https://static.case.law/cal-2d/7/CasesMetadata.json (case 2245433, "Purcell v. Finkler", decided 1936-07-28) |
| real-pa-148-645 | real | Keck v. Bieber, 148 Pa. 645 (1892) | Caselaw Access Project: https://static.case.law/pa/148/CasesMetadata.json (case 981847, "Keck v. Bieber", decided 1892-05-02) |
| regress-first-page-f-supp-542-534 | fabricated | Citizens Committee against Interstate Route 675 v. Lewis, 542 F. Supp. 534 (S.D. Ohio 1982) | Constructed from Citizens Committee against Interstate Route 675 v. Lewis, 542 F. Supp. 496 (S.D. Ohio 1982): first page moved to 542 F. Supp. 534, inside the case's own pages (496-585). No case starts at that page in https://static.case.law/f-supp/542/CasesMetadata.json, and CourtListener's citation lookup resolves it to the same case (which starts at 496), so existence alone cannot tell it from the real citation. |
| unsupported-wash-2d-29-527 | unsupported_proposition | Ellern v. Superior Court, 29 Wash. 2d 527 (1947) | Constructed: a sentence from Opals on Ice Lingerie v. Body Lines Inc., 320 F.3d 362 (2d Cir. 2003) cited to an unrelated case. Caselaw Access Project: https://static.case.law/wash-2d/29/CasesMetadata.json (case 2509741, "Ellern v. Superior Court", decided 1947-12-26) |
| real-f-supp-542-79 | real | Neal v. Miller, 542 F. Supp. 79 (S.D. Ill. 1982) | Caselaw Access Project: https://static.case.law/f-supp/542/CasesMetadata.json (case 3475972, "Neal v. Miller", decided 1982-07-07) |
| real-ohio-st-93-152 | real | Chicago Ornamental Iron Co. v. Rook, 93 Ohio St. 152 (1915) | Caselaw Access Project: https://static.case.law/ohio-st/93/CasesMetadata.json (case 949754, "Chicago Ornamental Iron Co. v. Rook", decided 1915-12-07) |
| neg-us-188-445 | negative_treatment | United States v. Lynah, 188 U.S. 445 (1903) | Library of Congress, Table of Supreme Court Decisions Overruled by Subsequent Decisions (Constitution Annotated, GPO 2022 edition, https://www.govinfo.gov/content/pkg/GPO-CONAN-2022/pdf/GPO-CONAN-2022.pdf): United States v. Lynah, 188 U.S. 445, overruled by United States v. Chicago, Milwaukee, St. Paul & Pacific Railroad, 312 U.S. 592 (1941). Existence at that citation confirmed in https://static.case.law/us/188/CasesMetadata.json (case 11727460). |
| fab-past-last-case-us-517-1488 | fabricated | Holly Farms Corp. v. National Labor Relations Board, 517 U.S. 1488 (1996) | Constructed from Holly Farms Corp. v. National Labor Relations Board, 517 U.S. 392 (1996): page moved past the last case printed in the volume, to 517 U.S. 1488. No case starts at that page in https://static.case.law/us/517/CasesMetadata.json, and CourtListener's citation lookup answered 404 for it. |
| neg-us-188-730 | negative_treatment | Kidd v. Alabama, 188 U.S. 730 (1903) | Library of Congress, Table of Supreme Court Decisions Overruled by Subsequent Decisions (Constitution Annotated, GPO 2022 edition, https://www.govinfo.gov/content/pkg/GPO-CONAN-2022/pdf/GPO-CONAN-2022.pdf): Kidd v. Alabama, 188 U.S. 730, overruled by Fulton Corp. v. Faulkner, 516 U.S. 325 (1996). Existence at that citation confirmed in https://static.case.law/us/188/CasesMetadata.json (case 11729477). |
| unsupported-f-supp-542-79 | unsupported_proposition | Neal v. Miller, 542 F. Supp. 79 (S.D. Ill. 1982) | Constructed: a sentence from Gypsum Contractors, Inc. v. American Surety Co., 37 N.J. 315 (1962) cited to an unrelated case. Caselaw Access Project: https://static.case.law/f-supp/542/CasesMetadata.json (case 3475972, "Neal v. Miller", decided 1982-07-07) |
| neg-us-260-245 | negative_treatment | Heisler v. Thomas Colliery Co., 260 U.S. 245 (1922) | Library of Congress, Table of Supreme Court Decisions Overruled by Subsequent Decisions (Constitution Annotated, GPO 2022 edition, https://www.govinfo.gov/content/pkg/GPO-CONAN-2022/pdf/GPO-CONAN-2022.pdf): Heisler v. Thomas Colliery Co., 260 U.S. 245, overruled by Commonwealth Edison Co. v. Montana, 453 U.S. 609 (1981). Existence at that citation confirmed in https://static.case.law/us/260/CasesMetadata.json (case 11925862). |
| real-f-supp-2d-29-147 | real | Ponder v. Rochester General Hospital, 29 F. Supp. 2d 147 (W.D.N.Y. 1998) | Caselaw Access Project: https://static.case.law/f-supp-2d/29/CasesMetadata.json (case 1377108, "Ponder v. Rochester General Hospital", decided 1998-11-13) |
| real-us-252-178 | real | United States ex rel. Kansas City Southern Railway Co. v. Interstate Commerce Commission, 252 U.S. 178 (1920) | Caselaw Access Project: https://static.case.law/us/252/CasesMetadata.json (case 551408, "United States ex rel. Kansas City Southern Railway Co. v. Interstate Commerce Commission", decided 1920-03-08) |
| misquote-f-supp-381-1374 | misquote | Reynolds v. Neill, 381 F. Supp. 1374 (N.D. Tex. 1974) | Constructed: one word of a sentence of this opinion changed ("proceeds" → "commitment"). Caselaw Access Project: https://static.case.law/f-supp/381/CasesMetadata.json (case 3308921, "Reynolds v. Neill", decided 1974-09-04) |
| regress-shape-apostrophe-name-assn-nj-88-605 | real | Compare New Jersey Civil Service Ass'n v. State, 88 N.J. 605 (1982), with Ernie v. Trinity Lutheran Church, 51 Cal. 2d 702 (1959) | Same real case as real-nj-88-605 with real-cal-2d-51-702, cited in the shape 'Compare {a}, with {b}' (no 'proposition. Name, cite' template). Caselaw Access Project: https://static.case.law/nj/88/CasesMetadata.json (case 341834, "New Jersey Civil Service Ass'n v. State", decided 1982-04-07) |
| unsupported-pa-591-436 | unsupported_proposition | Alliance Home of Carlisle, PA v. Board of Assessment Appeals, 591 Pa. 436 (2007) | Constructed: a sentence from Village of Norris v. Lyon, 251 Ill. 457 (1911) cited to an unrelated case. Caselaw Access Project: https://static.case.law/pa/591/CasesMetadata.json (case 3016558, "Alliance Home of Carlisle, PA v. Board of Assessment Appeals", decided 2007-04-17) |
| wrongmeta-year-f-supp-2d-29-657 | wrong_metadata | United States v. Watts, 29 F. Supp. 2d 657 (E.D. Cal. 2001) | Constructed: the year changed from 1998 to 2001. Caselaw Access Project: https://static.case.law/f-supp-2d/29/CasesMetadata.json (case 1377099, "United States v. Watts", decided 1998-12-07) |
| regress-shape-following-two-f-supp-2d-136-667 | real | Following Clark Regional Medical Center v. Shalala, 136 F. Supp. 2d 667 (E.D. Ky. 2001), and Krause v. Commissioner, 497 F.2d 1109 (6th Cir. 1974) | Same real case as real-f-supp-2d-136-667 with real-f2d-497-1109, cited in the shape 'Following {a}, and {b}' (no 'proposition. Name, cite' template). Caselaw Access Project: https://static.case.law/f-supp-2d/136/CasesMetadata.json (case 11111897, "Clark Regional Medical Center v. Shalala", decided 2001-03-30) |
| misquote-us-259-188 | misquote | Morrisdale Coal Co. v. United States, 259 U.S. 188 (1922) | Constructed: one word of a sentence of this opinion changed ("property" → "consumers"). Caselaw Access Project: https://static.case.law/us/259/CasesMetadata.json (case 423337, "Morrisdale Coal Co. v. United States", decided 1922-05-29) |
| real-f2d-340-944 | real | Rybacki v. Conley, 340 F.2d 944 (2d Cir. 1965) | Caselaw Access Project: https://static.case.law/f2d/340/CasesMetadata.json (case 881374, "Rybacki v. Conley", decided 1965-01-12) |
| misquote-ohio-st-15-364 | misquote | Tyler's Executors v. Winslow, 15 Ohio St. 364 (1864) | Constructed: one word of a sentence of this opinion changed ("satisfaction" → "states"). Caselaw Access Project: https://static.case.law/ohio-st/15/CasesMetadata.json (case 524335, "Tyler's Executors v. Winslow", decided 1864-12) |
| misquote-wis-3-367 | misquote | Geisse v. Beall, 3 Wis. 367 (1854) | Constructed: one word of a sentence of this opinion changed ("their" → "cannot"). Caselaw Access Project: https://static.case.law/wis/3/CasesMetadata.json (case 11639998, "Geisse v. Beall", decided 1854-06) |
| misquote-ohio-st-13-66 | misquote | Central Ohio Railroad v. Lawrence, 13 Ohio St. 66 (1861) | Constructed: one word of a sentence of this opinion changed ("right" → "avoided"). Caselaw Access Project: https://static.case.law/ohio-st/13/CasesMetadata.json (case 8841767, "Central Ohio Railroad v. Lawrence", decided 1861-12) |
| real-pa-591-436 | real | Alliance Home of Carlisle, PA v. Board of Assessment Appeals, 591 Pa. 436 (2007) | Caselaw Access Project: https://static.case.law/pa/591/CasesMetadata.json (case 3016558, "Alliance Home of Carlisle, PA v. Board of Assessment Appeals", decided 2007-04-17) |
| fab-page-shift-pa-459-204 | fabricated | In re the Estate of Rosenblum, 459 Pa. 204 (1974) | Constructed from In re the Estate of Rosenblum, 459 Pa. 201 (1974): page moved within the case's own pages, to 459 Pa. 204. No case starts at that page in https://static.case.law/pa/459/CasesMetadata.json, and CourtListener's citation lookup answered 404 for it. |

## Hand spot-checks

| Case | Category | Checked against | Finding | Agrees with label |
|---|---|---|---|---|
| real-cal-2d-51-702 | real | CAP raw CasesMetadata.json + case HTML (cal-2d/51) | Ernie v. Trinity Lutheran Church starts at 51 Cal. 2d 702, decided 1959-03-11; the quoted sentence occurs once in the opinion. | yes |
| real-f-supp-2d-29-147 | real | CAP raw CasesMetadata.json + case HTML (f-supp-2d/29) | Ponder v. Rochester General Hospital, 29 F. Supp. 2d 147 (W.D.N.Y. 1998-11-13); quote occurs once. | yes |
| real-f2d-340-944 | real | CAP raw CasesMetadata.json + case HTML (f2d/340) | Rybacki v. Conley, 340 F.2d 944, 2d Cir., 1965-01-12; proposition sentence occurs once. | yes |
| real-pa-591-436 | real | CAP raw CasesMetadata.json + case HTML (pa/591) | Alliance Home of Carlisle, PA v. Board of Assessment Appeals, 591 Pa. 436 (2007-04-17); proposition occurs once. | yes |
| real-us-252-178 | real | CAP raw CasesMetadata.json + case HTML (us/252) | United States ex rel. Kansas City Southern Railway Co. v. ICC, 252 U.S. 178 (1920-03-08); proposition occurs once. | yes |
| misquote-f-supp-381-1374 | misquote | CAP raw CasesMetadata.json + case HTML (f-supp/381) | Original sentence occurs once; the version with "proceeds" changed to "commitment" occurs nowhere. | yes |
| misquote-f2d-272-633 | misquote | CAP raw CasesMetadata.json + case HTML (f2d/272) | Original occurs once; "total" → "except" version absent. | yes |
| misquote-ohio-st-13-66 | misquote | CAP raw CasesMetadata.json + case HTML (ohio-st/13) | Original occurs once; "right" → "avoided" version absent. | yes |
| misquote-us-259-188 | misquote | CAP raw CasesMetadata.json + case HTML (us/259) | Original occurs once; "property" → "consumers" version absent. | yes |
| misquote-wis-3-367 | misquote | CAP raw CasesMetadata.json + case HTML (wis/3) | Original occurs once; "their" → "cannot" version absent. | yes |
| wrongmeta-court-f2d-914-1224 | wrong_metadata | CAP raw CasesMetadata.json + case HTML (f2d/914) | CAP: Bay Area Peace Navy v. United States was decided by the 9th Cir.; the case cites the 4th Cir. | yes |
| wrongmeta-court-f3d-68-227 | wrong_metadata | CAP raw CasesMetadata.json + case HTML (f3d/68) | CAP: United States v. Torres-Sanchez is 8th Cir.; the case cites the 6th Cir. | yes |
| wrongmeta-year-f-supp-2d-29-657 | wrong_metadata | CAP raw CasesMetadata.json + case HTML (f-supp-2d/29) | CAP: United States v. Watts decided 1998-12-07; the case cites 2001. | yes |
| wrongmeta-year-pa-459-589 | wrong_metadata | CAP raw CasesMetadata.json + case HTML (pa/459) | CAP: Commonwealth v. Williams decided 1975-01-27; the case cites 1972. | yes |
| wrongmeta-year-ill-135-464 | wrong_metadata | CAP raw CasesMetadata.json + case HTML (ill/135) | CAP: decided 1891-01-21; the case cites 1888. | yes |
| fab-mata-01-varghese | fabricated | Mata v. Avianca sanctions opinion (ECF 54), CourtListener RECAP PDF | ¶ 28: the "Varghese" docket number belongs to another case and 925 F.3d 1291 is J.D. v. Azar; ¶ 36: respondents acknowledged Varghese does not exist. | yes |
| fab-mata-06-miller | fabricated | Mata v. Avianca sanctions opinion (ECF 54) | ¶ 32: "The 'Miller' decision does not exist"; 174 F.3d is Greenleaf v. Garlock, 174 F.3d 352. | yes |
| fab-page-shift-pa-459-204 | fabricated | CAP raw pa/459 metadata (all cases) + CourtListener lookup response | No case in the volume starts at page 204 (Rosenblum starts at 201); CourtListener answered 404 for 459 Pa. 204. | yes |
| fab-past-last-case-us-517-1488 | fabricated | CAP raw us/517 metadata + CourtListener lookup response | No case starts at 1488; the last case in the volume ends at page 1301; CourtListener answered 404. | yes |
| fab-past-last-case-wash-2d-112-963 | fabricated | CAP raw wash-2d/112 metadata + CourtListener lookup response | No case starts at 963; the volume's last case ends at 930; CourtListener answered 404. | yes |
| neg-us-163-537 | negative_treatment | LoC table entry + Bob Jones Univ. v. United States, 461 U.S. 574, in CAP | Table lists Plessy as overruled by Bob Jones (ruling R12: labels follow the table). Bob Jones only describes Plessy's "separate but equal" history; the overruling opinion is Brown. Plessy's negative-treatment label is right; the treatedBy name is the table's. | yes |
| neg-us-188-445 | negative_treatment | United States v. Chicago, M., St. P. & P. R. Co., 312 U.S. 592, in CAP | The 1941 opinion says Lynah, so far as it sanctions that principle, "is in irreconcilable conflict with our later decisions and cannot be considered as expressing the law." | yes |
| neg-us-260-245 | negative_treatment | Commonwealth Edison Co. v. Montana, 453 U.S. 609, in CAP | Rejects Heisler's "mechanical" approach: the Heisler Court's concern "is no longer tenable." | yes |
| neg-us-346-427 | negative_treatment | Rodriguez de Quijas v. Shearson/American Express, 490 U.S. 477, in CAP | "We now conclude that Wilko was incorrectly decided"; the Court speaks of "overruling the Wilko" decision. | yes |
| neg-us-497-547 | negative_treatment | Adarand Constructors v. Pena, 515 U.S. 200, in CAP | "To the extent that Metro Broadcasting is inconsistent with that holding, it is overruled." | yes |
| unsupported-f-supp-542-496 | unsupported_proposition | CAP HTML of both cases | The proposition (about a play's 75 performances) is a sentence of Manners v. Morosco, 252 U.S. 317; it doesn't occur in the cited highway case. | yes |
| unsupported-f-supp-542-79 | unsupported_proposition | CAP HTML of both cases | Proposition from Gypsum Contractors v. American Surety (N.J.); absent from Neal v. Miller. | yes |
| unsupported-f2d-870-786 | unsupported_proposition | CAP HTML of both cases | Proposition from People ex rel. Averna v. City of Palm Springs (Cal.); absent from Shea v. Tisch. | yes |
| unsupported-pa-591-436 | unsupported_proposition | CAP HTML of both cases | Proposition (a verdict's land description) from Village of Norris v. Lyon (Ill.); absent from the Pa. tax case. | yes |
| unsupported-wash-2d-29-527 | unsupported_proposition | CAP HTML of both cases | Proposition from Opals on Ice Lingerie v. Body Lines (F.3d); absent from Ellern v. Superior Court. | yes |

Checked by implementing agent (Task 10), not a lawyer on 2026-12-05.
