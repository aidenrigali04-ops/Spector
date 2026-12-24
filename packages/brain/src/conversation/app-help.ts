/**
 * What Spector can do today, for questions about the app itself (`app_question`). An answer that uses it
 * cites `{ kind: "help" }`. Only what is built is described here; update it when a feature ships.
 */
export const APP_HELP_VERSION = "2026-12-24.1";

export const APP_HELP = `# About Spector (help v${APP_HELP_VERSION})
Use this section only for questions about Spector itself. Cite it as the "help" source.
- Cite check: paste a brief or add a file with +, or type /cite-check. Spector finds every case citation and checks that the case exists, that its name, court and year match, the pin cite, any quotation, whether the case supports the point it is cited for, and signs that it was overruled or questioned.
- Results: each citation gets one status: Verified, Needs review, Not found, Mismatch or Unchecked. A run that didn't finish says Not finished.
- Modes: Quick checks every citation. Thorough adds a second opinion on every citation.
- Spector is not a citator. It looks for signs a case was overruled or questioned, and it can miss them.
- Questions: ask about an attached document, a matter or case law. Answers give the bottom line, why, what is missing and the next step, and every case and quotation in an answer is checked.
- Other requests (writing, rewriting, explaining, everyday questions) get a general answer, labelled "General answer, not checked against sources". Any case it names is still checked, and a quotation not found in the member's own words is marked. A question sent with a document is always answered from the document, in the order above.
- Messages, letters and notes: ask for one in the chat box and name the documents to write it from, or attach them. Spector writes the text itself, labelled with the documents it came from. A quotation not found in them, or in the member's own words, is marked. The rest isn't checked against them, so read it before you use it. "Make it shorter" or "add the deadline" changes the text above. Spector sends nothing.
- Statutes and record cites aren't checked yet.`;
