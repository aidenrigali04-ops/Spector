/*
 * Documents federal e-signature law doesn't cover (ESIGN Act, 15 U.S.C. § 7003; UETA § 3 mirrors it). Spector flags
 * a body that reads like one before it is sent; the lawyer decides. A flag is a prompt to check, not a ruling: a
 * fee agreement in a divorce matter can be signed electronically, a divorce decree can't.
 */

export type ExclusionKind =
  | "wills"
  | "family"
  | "court"
  | "utility"
  | "foreclosure"
  | "insurance"
  | "recall"
  | "hazmat";

export interface Exclusion {
  kind: ExclusionKind;
  label: string;
  why: string;
  /** The phrase that matched, as the body has it. */
  match: string;
}

const RULES: { kind: ExclusionKind; label: string; why: string; pattern: RegExp }[] = [
  {
    kind: "wills",
    label: "Wills, codicils and testamentary trusts",
    why: "ESIGN doesn't cover the creation and execution of wills, codicils or testamentary trusts.",
    pattern: /\b(last will and testament|codicil|testamentary trust|testator|testatrix)\b/i,
  },
  {
    kind: "family",
    label: "Adoption, divorce and family law",
    why: "ESIGN doesn't cover adoption, divorce or other family-law matters.",
    pattern: /\b(decree of (?:divorce|dissolution)|petition for (?:divorce|dissolution|adoption)|adoption (?:decree|consent)|consent to adoption|custody order)\b/i,
  },
  {
    kind: "court",
    label: "Court orders, notices and pleadings",
    why: "ESIGN doesn't cover court orders, notices or official court documents, including briefs and pleadings.",
    pattern: /\b(it is (?:hereby )?ordered|court order|order of the court|notice of hearing|summons|subpoena)\b/i,
  },
  {
    kind: "utility",
    label: "Utility shut-off notices",
    why: "Notice of cancellation or termination of utility services must be given on paper.",
    pattern: /\b(termination of (?:utility|electric|gas|water) service|utility (?:shut-?off|disconnection))\b/i,
  },
  {
    kind: "foreclosure",
    label: "Foreclosure and eviction notices",
    why: "Notice of default, foreclosure, eviction or repossession on a primary residence must be given on paper.",
    pattern: /\b(notice of (?:default|foreclosure|eviction|repossession)|notice to (?:quit|vacate))\b/i,
  },
  {
    kind: "insurance",
    label: "Health or life insurance cancellation",
    why: "Notice cancelling health or life insurance benefits must be given on paper.",
    pattern: /\b(cancell?ation of (?:health|life) insurance|termination of (?:health|life) insurance)\b/i,
  },
  {
    kind: "recall",
    label: "Product recalls",
    why: "Product recall notices affecting health or safety must be given on paper.",
    pattern: /\b(product recall|recall notice)\b/i,
  },
  {
    kind: "hazmat",
    label: "Hazardous materials",
    why: "Documents required to accompany hazardous materials in transport must be on paper.",
    pattern: /\b(hazardous materials? (?:shipping|transport)|dangerous goods declaration)\b/i,
  },
];

/** What in a title and body looks excluded from e-signature, each kind once. */
export function esignExclusions(title: string, body: string): Exclusion[] {
  const text = `${title}\n${body}`;
  const out: Exclusion[] = [];
  for (const rule of RULES) {
    const m = rule.pattern.exec(text);
    if (m) out.push({ kind: rule.kind, label: rule.label, why: rule.why, match: m[0] });
  }
  return out;
}
