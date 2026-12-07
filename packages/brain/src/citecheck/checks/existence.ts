import type { CheckResult } from "@specter/core";
import type { LookupOutcome } from "../lookup";

const UNPUBLISHED_COPY =
  "Could not find this case. If it is an unpublished decision, confirm it in Westlaw or Lexis.";

/**
 * Existence: whether a source holds the cited case. Red means "could not be verified", so the copy names
 * only the sources that were actually asked and never claims the case is fake.
 */
export function existenceCheck(o: LookupOutcome): CheckResult {
  switch (o.kind) {
    case "found":
      return {
        kind: "existence",
        outcome: "pass",
        performedBy: "code",
        reason: `Found in ${o.case.label}`,
      };
    case "absent": {
      const reason = o.unpublishedHint
        ? UNPUBLISHED_COPY
        : o.asked.length > 0
          ? `Could not find this case in ${o.asked.join(" or ")}`
          : "Could not find this case";
      return { kind: "existence", outcome: "fail", performedBy: "code", reason };
    }
    case "uncertain":
      return { kind: "existence", outcome: "uncertain", performedBy: "code", reason: o.reason };
  }
}
