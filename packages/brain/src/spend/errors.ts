import { BrainError } from "../providers/types";

/**
 * A live model call the spend ledger would not let run. Never caught as an ordinary model failure: a check
 * that meets one fails the whole run (support.ts, treatment.ts), and the evals runner stops cleanly on it.
 */
export class SpendRefusal extends BrainError {
  constructor(message: string) {
    super(message, "spend_cap");
    this.name = "SpendRefusal";
  }
}

/**
 * The hard stop (PLAN.md cost rules, owner 2026-12-06). `no_cap`: SPECTOR_SPEND_CAP_USD is unset, empty, zero or
 * unparseable, so no live call may run. `cap_reached`: spent + reserved + this call's worst case would pass the
 * cap. `ledger_unavailable`: the ledger file can't be read, locked or written, so nothing can be counted.
 */
export class SpendCapReached extends SpendRefusal {
  constructor(
    readonly reason: "no_cap" | "cap_reached" | "ledger_unavailable",
    detail: string,
  ) {
    super(detail);
    this.name = "SpendCapReached";
  }
}

/** A model with no price in profiles.ts. It must never run: it would otherwise count as $0. */
export class UnpricedModelError extends SpendRefusal {
  constructor() {
    super("A model with no price was asked to run; add its price in profiles.ts.");
    this.name = "UnpricedModelError";
  }
}
