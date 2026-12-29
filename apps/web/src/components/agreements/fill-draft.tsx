"use client";

import { draftBlanks, partyNames } from "@spector/core/agreements";
import type { DocFill } from "@spector/core/docs";
import { TextCursorInput } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { agreementAction } from "@/app/(paper)/(app)/agreements/actions";
import type { AgreementDetail } from "@/server/agreements/queries";
import { BlankFills, NoBlanks, type HeldBlanks } from "../docs/blank-fills";
import { OFFLINE_COPY } from "../ai/asking";
import { useShell } from "../shell/shell-context";
import { FILL_IT_IN } from "./card-words";
import { CheckSection, useReadsAs, type CheckWords, type DraftHost } from "./check-text";
import { useDraftCheck, type DraftCheck } from "./draft-check";
import type { Reads } from "./reword-at";

/*
 * Filling a draft in (AI in Agreements, part 5), in Spector's panel: its empty variables and the blanks typed in its text,
 * each with what the client's records have for it and where that's kept, to fill or leave. The list is Docs' own, Smart
 * fill (components/docs/blank-fills.tsx). A variable is filled through its action, as its panel does; a blank in the text
 * is the lawyer's edit. A signer's field is never listed, and nothing goes in that nobody pressed.
 */

/** `reads`: what the variables and fields read as when it was read, as for a proofread. */
export interface FillRead {
  fill: DocFill;
  reads: Reads;
  notRead: string[];
}
export type DraftFill = DraftCheck<FillRead>;
export const useDraftFill = (agreementId: string, asks: number, settle: () => Promise<boolean>): DraftFill => useDraftCheck<FillRead>(`/api/agreements/${agreementId}/fill`, "fill", asks, settle);

const WORDS: CheckWords = {
  label: "Fill in the blanks",
  ask: FILL_IT_IN,
  again: "Look again",
  hint: "What the client's and the matter's records say goes in them, each to fill or leave.",
  asking: "Looking through the records…",
};

export function FillDraft({ checking, host, agreement: a }: { checking: DraftFill; host: DraftHost; agreement: AgreementDetail }) {
  const { notify } = useShell();
  const router = useRouter();
  // What was set is known before the page has been read again.
  const [latest, setLatest] = useState<{ after: AgreementDetail["variables"]; values: AgreementDetail["variables"] } | null>(null);
  const values = latest?.after === a.variables ? latest.values : a.variables;
  const held: HeldBlanks = {
    valueOf: (key) => (a.usedVariables.includes(key) ? (values[key] ?? "").trim() : null),
    set: async (changes) => {
      const each = (value: "was" | "now") => Object.fromEntries([...changes].map(([key, change]) => [key, change[value]]));
      const result = await agreementAction("set_agreement_variables", { agreement_id: a.id, values: each("now"), expected: each("was") }).catch(() => null);
      if (!result) {
        notify(OFFLINE_COPY);
        return false;
      }
      if (result.ok) setLatest({ after: a.variables, values: (result.data as { variables: AgreementDetail["variables"] }).variables });
      else notify(result.message);
      router.refresh();
      return result.ok;
    },
  };
  const blank = useMemo(() => draftBlanks(a.content, a.variables, partyNames(a.recipients)).blanks.length > 0, [a.content, a.variables, a.recipients]);
  if (!blank && !checking.readings.length && !checking.now) return null;
  const onRest = checking.now?.status === "asking" ? null : checking.run;
  return (
    <CheckSection checking={checking} words={WORDS} icon={TextCursorInput}>
      {(found, last) => <Filled found={found} host={host} held={held} onRest={last ? onRest : null} />}
    </CheckSection>
  );
}

function Filled({ found: { fill, reads: asRead, notRead }, host, held, onRest }: { found: FillRead; host: DraftHost; held: HeldBlanks; onRest: ((from: number) => void) | null }) {
  const reads = useReadsAs(asRead);
  if (fill.status === "no_blanks") return <NoBlanks fill={fill} of="agreement" />;
  if (fill.status === "refused") return <p className="text-ink-2">Spector couldn&apos;t go through the records for this agreement&apos;s blanks.</p>;
  return <BlankFills fill={fill} host={{ ...host, reads }} notRead={notRead} held={held} of="agreement" onRest={onRest} />;
}
