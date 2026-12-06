import { CHECK_KINDS, CHECK_LABELS, wordDiff, type CheckOutcome, type CitationView } from "@spector/core";
import { clsx } from "clsx";
import { Check, CircleDashed, CircleHelp, Minus, TriangleAlert, X, type LucideIcon } from "lucide-react";

const OUTCOME_UI: Record<CheckOutcome, { Icon: LucideIcon; tone: string; word: string }> = {
  pass: { Icon: Check, tone: "text-trust-verified", word: "Passed" },
  not_applicable: { Icon: Minus, tone: "text-muted", word: "Not applicable" },
  warn: { Icon: TriangleAlert, tone: "text-trust-caution", word: "Needs a look" },
  uncertain: { Icon: CircleHelp, tone: "text-trust-caution", word: "Uncertain" },
  fail: { Icon: X, tone: "text-trust-unverified", word: "Failed" },
  out_of_coverage: { Icon: CircleHelp, tone: "text-trust-grey", word: "Unchecked" },
};

/**
 * The six checks for one citation, each with its plain-language reason (UI-PLAN.md §6–7). `settled`: the
 * run stopped before finishing, so a check with no result reads "Not finished", not "Checking…".
 */
export function CheckList({
  citation,
  dense = false,
  settled = false,
}: {
  citation: CitationView;
  dense?: boolean;
  settled?: boolean;
}) {
  const ran = CHECK_KINDS.filter((k) => citation.checks[k]);
  const stopped = citation.badge !== undefined && ran.length < CHECK_KINDS.length;

  return (
    <ul className={clsx("flex flex-col", dense ? "gap-2" : "gap-3")}>
      {CHECK_KINDS.map((kind) => {
        const check = citation.checks[kind];
        if (!check && stopped) return null;
        const ui = check ? OUTCOME_UI[check.outcome] : null;
        const Icon = ui?.Icon ?? CircleDashed;
        return (
          <li key={kind} className="flex gap-2.5">
            <Icon aria-hidden className={clsx("mt-0.5 size-4 shrink-0", ui?.tone ?? "text-muted")} strokeWidth={2.25} />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium">
                {CHECK_LABELS[kind]}
                <span className="sr-only">: {ui?.word ?? (settled ? "Not finished" : "Checking")}</span>
              </p>
              <p className="text-sm text-muted">{check?.reason ?? (settled ? "Not finished" : "Checking…")}</p>
              {check?.quotedText && check.evidenceText && check.outcome !== "pass" ? (
                <QuoteDiff source={check.evidenceText} quoted={check.quotedText} />
              ) : null}
            </div>
          </li>
        );
      })}
      {stopped ? (
        <li className="text-sm text-muted">The other checks stopped here: they need a case that exists.</li>
      ) : null}
    </ul>
  );
}

/**
 * Source vs. quote, word by word, shown as the fix: the quote's wrong words struck through, the
 * opinion's words highlighted. Marked by strikethrough and screen-reader text, never color alone.
 */
export function QuoteDiff({ source, quoted }: { source: string; quoted: string }) {
  // Read as an edit: the struck word comes before its replacement ("are ~~always~~ inherently").
  const parts = wordDiff(source, quoted);
  for (let i = 0; i < parts.length - 1; i++) {
    if (parts[i]!.op === "removed" && parts[i + 1]!.op === "added") {
      [parts[i], parts[i + 1]] = [parts[i + 1]!, parts[i]!];
      i++;
    }
  }
  return (
    <figure className="mt-2 rounded-[10px] bg-surface-2 px-3 py-2 font-serif text-[15px] leading-relaxed">
      <figcaption className="mb-1 font-sans text-xs text-muted">The fix: strike what you wrote, keep what the opinion says</figcaption>
      <p>
        {parts.map((p, i) => (
          <span key={i}>
            {i > 0 ? " " : null}
            {p.op === "same" ? (
              p.text
            ) : p.op === "added" ? (
              <del className="text-trust-unverified decoration-2">
                <span className="sr-only">your quote says: </span>
                {p.text}
              </del>
            ) : (
              <ins className="bg-trust-verified-bg text-trust-verified no-underline">
                <span className="sr-only">the opinion says: </span>
                {p.text}
              </ins>
            )}
          </span>
        ))}
      </p>
    </figure>
  );
}
