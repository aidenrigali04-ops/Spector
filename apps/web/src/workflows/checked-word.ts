/** A quote the check proved wrong, and the source's own words for it. */
export interface CheckedWordChange {
  citation: string;
  replace: string;
  replaceWith: string;
}

export interface CheckedWordInput {
  title: string;
  /** The text the check covered, whole. */
  text: string;
  /** The version of the text the check covered. */
  version: string;
  checkId: string;
  summary: string;
  notice: string;
  changes: CheckedWordChange[];
  /** Every citation that is not Verified, with why. */
  flagged: { citation: string; status: string; reason: string | null }[];
  /** When the file was asked for: the date its tracked changes carry. */
  at: string;
}

export type CheckedWordOutput = { kind: "checked-word" } & CheckedWordInput;

/**
 * A checked document on its way to a Word file (connector slice 4b). It does no work: the run is where the text
 * and the check's corrections wait for the lawyer's browser to ask for the file, under the same ownership and the
 * same retention purge as a check's own run. Nothing is saved anywhere else.
 */
export async function checkedWordWorkflow(input: CheckedWordInput): Promise<CheckedWordOutput> {
  "use workflow";
  return { kind: "checked-word", ...input };
}
