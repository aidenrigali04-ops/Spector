# Cite-check prompt versions

Each prompt carries a version constant. Change the prompt text, bump the constant and add a line here in the same commit. Re-run the cite-check evals before relying on a new version.

## Support (`support.ts`, `SUPPORT_PROMPT_VERSION`)

- `2026-12-05.1`: first version. Reviews whether an opinion supports the proposition a brief cites it for. Opinion, proposition and citation are wrapped as data. Verdicts match `ClaimAudit`. The supporting quote must be copied character for character.
- `2026-12-25.1`: rule 6 only. A reason for anything short of supported says what the opinion holds first, then how the proposition differs, and never describes the proposition's structure instead. Verdict rules unchanged. From the lawyer walkthrough of 2026-12-24 (a case holding the opposite was explained as "supports none of the three points bundled in the proposition"). Needs a live eval run before its results are relied on.

## Treatment (`treatment.ts`, `TREATMENT_PROMPT_VERSION`)

- `2026-12-05.1`: first version. Classifies one search snippet as negative, neutral or unclear for the cited case only. A snippet that does not mention the cited case is neutral. The cited case name and the snippet are wrapped as data.
- `2026-12-05.2`: "negative" now means the snippet says the cited case was overruled, abrogated, superseded, or called into doubt. The schema description, the system prompt and the user turn use the same wording. `<cited_case>` carries the case name and its citation. A snippet that is not about the cited case is still neutral.
- `2026-12-07.1`: replaced. The model now reads one passage that code flagged around a mention of the cited case (not a search snippet) and labels it negative, caution or neutral, names the signal, says whether the citing opinion did it itself, and quotes the words it relied on. Code drops a quote that is not in the fetched text. Runs on the `treatmentPassage` role.

## Bindings

- 2026-12-08: the support auditor (`FIXED_ROLES.auditor`) runs on Claude Sonnet at high effort, no longer on the second family (`GEMINI_AUDITOR`, kept). The prompt is unchanged (`2026-12-05.1`). Needs a live eval run before its results are relied on.

## Constitution

Both reviewers get the ledger variant of the Constitution (`LEDGER_CONSTITUTION`). Its versions are listed in `../../conversation/VERSIONS.md`; `2026-12-07.1` changes only rule 3's example for these roles (no "good law").
