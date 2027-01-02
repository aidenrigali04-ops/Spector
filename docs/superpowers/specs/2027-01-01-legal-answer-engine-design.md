# The legal answer engine: design

Owner, 2027-01-01: results don't show what lawyers look for, and the fix belongs in the function that produces them. Approach A was chosen: rebuild the order of the work, then tune each step in a tournament.

## Why

A legal question outside Research was answered from the model's general knowledge. A Research answer opened with a report on the search, and cited cases from excerpts nobody had read for the question. A lawyer needs the answer, the controlling authority and its page, the strongest case against, and the next step.

## The order

1. **Issue.** One call states the issue and the usual rule, and writes searches for the rule and for contrary authority.
2. **Find.** Our own copy of the opinions first. A plain question makes at most one live CourtListener request.
3. **Read.** A small model reads each opinion on the issue: its bearing, its holding, one sentence of the court's own words. Code holds that sentence to the opinion and refuses one from a dissent or concurrence.
4. **Weigh.** Code, never the model, says what binds and what was overruled.
5. **Write.** Answer, controlling rule, facts applied, contrary authority, next step, then the search line.
6. **Challenge.** The citation checks run, and code lists what is wrong. One rewrite is allowed. It replaces the answer only when it is less wrong, was looked up as far, and keeps what was sound.

## Approaches considered

- **A. Rebuild the order (chosen).** Changes what the answer rests on. Costs one small model call per case and some seconds before the first word.
- **B. Reword the answer prompt.** Cheap, but the writer would still be given unread excerpts.
- **C. An agent that searches until satisfied.** Better recall, but unbounded time, cost and CourtListener use.

## What was measured

20 issues, each with a rule and a contrary case; 17 ways of asking; every fourth issue held out. Scores are out of 100, set by code. The labels are constructed and **not yet confirmed by an attorney**, so none of this may be published.

| Step | Matches | Before | Now |
|---|---|---|---|
| Search wording | 663 | 83.7 | 89.2 |
| Reading an opinion | 960 | 78.5 | 82.4 (within the margin) |
| Written answer | 60 | 63.3 | 84.7 |
| Written answer, shorter wording | 44 of 60, stopped by the spend cap | 65.3 | 92.7 |

The written-answer score rewards opening with the answer, which the old request forbade: that accounts for 20 points of the gap. Both versions were given the same three cases, so it does not measure search. The rewrite step is covered by tests, not by the tournament.

## Later slices

- **Statutes (built).** The search call names the United States Code sections a question turns on; code reads each from `sources.lawText` and shows the cited subsection, its date, and whether it is repealed or has an amendment pending.
- **Answers over a document (built).** They get the same challenge and one rewrite. A rewrite may not lose a point that rests on the member's papers.

## Not done yet

- State codes and federal regulations.
- Briefs and drafts.
- A dissent in CourtListener's own text is not marked, so step 3 cannot refuse it there. Our copy and the Caselaw Access Project's are marked.
