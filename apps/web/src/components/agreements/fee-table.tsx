import { feeAmountText, feePrice, feeTotal, feeWords, HOURLY_NOTE, type FeeRow, type VariableValues } from "@spector/core/agreements";
import { formatMoney } from "@spector/core";
import { clsx } from "clsx";
import { Fragment } from "react";

/*
 * A fee table as every page draws it: the draft, the signer's page and the signed copy. On a phone it keeps its three
 * columns, since how each is priced is a few words.
 */

const CELL = "border-b border-line py-2 align-top";
const TO_FILL = "rounded-sm border border-dashed border-warn-line bg-warn-soft px-1 text-warn";

/** A row's words, with its variables as their values, or marked with their names while they're empty. */
function Words({ text, variables }: { text: string; variables: VariableValues }) {
  return feeWords(text).map((w, i) => {
    if ("text" in w) return <Fragment key={i}>{w.text}</Fragment>;
    const value = variables[w.key]?.trim();
    return value ? (
      <Fragment key={i}>{value}</Fragment>
    ) : (
      <span key={i} title={`${w.key} is empty`} className={clsx("font-mono text-[0.85em]", TO_FILL)}>
        {w.key}
      </span>
    );
  });
}

export function FeeTable({ rows, variables, className }: { rows: readonly FeeRow[]; variables: VariableValues; className?: string }) {
  const { cents, hourly } = feeTotal(rows);
  return (
    <table className={clsx("w-full border-collapse text-left text-[14px] leading-[1.5] text-ink-2", className)}>
      <caption className="sr-only">Fees</caption>
      <thead>
        <tr className="text-xs text-muted">
          <th scope="col" className="border-b border-line-strong py-1.5 pr-3 font-medium">
            Service
          </th>
          <th scope="col" className="border-b border-line-strong py-1.5 pr-3 font-medium">
            Price
          </th>
          <th scope="col" className="border-b border-line-strong py-1.5 text-right font-medium">
            Amount
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i} className="break-inside-avoid">
            <th scope="row" className={clsx(CELL, "pr-3 font-normal")}>
              <span className={clsx("block break-words", r.service ? "text-ink" : `w-fit ${TO_FILL}`)}>{r.service ? <Words text={r.service} variables={variables} /> : "Service"}</span>
              {r.detail ? <span className="block text-xs break-words text-muted"><Words text={r.detail} variables={variables} /></span> : null}
            </th>
            <td className={clsx(CELL, "pr-3 tabular-nums")}>
              <span className={r.cents === null && r.charge !== "flat" ? TO_FILL : undefined}>{feePrice(r)}</span>
            </td>
            <td className={clsx(CELL, "text-right whitespace-nowrap tabular-nums", r.charge === "hourly" ? "text-muted" : "text-ink")}>
              <span className={r.cents === null && r.charge !== "hourly" ? TO_FILL : undefined}>{feeAmountText(r)}</span>
            </td>
          </tr>
        ))}
      </tbody>
      {cents === null ? null : (
        <tfoot>
          <tr className="break-inside-avoid">
            <th scope="row" colSpan={2} className="py-2 pr-3 align-top font-semibold text-ink">
              Total
              {hourly ? <span className="block text-xs font-normal text-muted">{HOURLY_NOTE}</span> : null}
            </th>
            <td className="py-2 text-right align-top font-semibold whitespace-nowrap text-ink tabular-nums">{formatMoney(cents)}</td>
          </tr>
        </tfoot>
      )}
    </table>
  );
}
