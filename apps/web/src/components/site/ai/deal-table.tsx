"use client";

import { clsx } from "clsx";
import { Fragment, useState } from "react";
import { H2, LEDE, SampleNote, SECTION_Y, Shell, Soft } from "../heading";

interface Cell {
  answer: string;
  page: number;
  /** The passage the answer is linked to, with the words that decide it. */
  passage: [before: string, words: string, after: string];
  state?: "Needs review";
}
const ASKED = ["Does a sale need consent?", "When does it end?", "Does it renew by itself?"];
const DEAL: { contract: string; by: string; cells: [Cell, Cell, Cell] }[] = [
  {
    contract: "Equipment loan, Harbor Bank",
    by: "Marcus Lisle",
    cells: [
      { answer: "Yes", page: 9, passage: ["", "Any change of ownership of Borrower is a default", " unless Lender has consented in writing before the change."] },
      { answer: "Mar 1, 2029", page: 2, passage: ["The unpaid balance and all interest ", "are due in full on March 1, 2029", "."] },
      { answer: "No", page: 2, passage: ["", "This loan may not be extended", " except by a writing signed by Lender."] },
    ],
  },
  {
    contract: "Access software, Gatewise",
    by: "Priya Natarajan",
    cells: [
      { answer: "Yes", page: 3, passage: ["Customer ", "may not transfer this license without Gatewise’s written consent", ", which Gatewise may refuse."] },
      { answer: "Jun 30, 2028", page: 1, passage: ["", "This license runs through June 30, 2028", ", at each site listed in the order."] },
      { answer: "No", page: 1, passage: ["It ends on that date ", "unless the parties sign a new order", "."] },
    ],
  },
  {
    contract: "Ground lease, Site 2",
    by: "Priya Natarajan",
    cells: [
      { answer: "No", page: 14, passage: ["Tenant ", "may assign this lease to a buyer of its business without Landlord’s consent", ", on ten days’ notice."] },
      { answer: "Dec 31, 2031", page: 2, passage: ["", "The term ends on December 31, 2031", "."] },
      { answer: "Yes", page: 5, passage: ["", "The term extends for five years unless Tenant gives notice", " at least one year before it ends."] },
    ],
  },
  {
    contract: "Waste hauling, Casco Disposal",
    by: "Sam Reyes",
    cells: [
      { answer: "No", page: 2, passage: ["", "This agreement binds the parties and their successors", "."], state: "Needs review" },
      { answer: "Aug 14, 2027", page: 1, passage: ["", "The first term ends on August 14, 2027", "."] },
      { answer: "Yes", page: 1, passage: ["It then ", "renews for one year at a time unless either party gives sixty days’ notice", "."] },
    ],
  },
];

/** A review table: one contract to a row, one question to a column. Pressing an answer shows the words it came from. */
export function DealTable() {
  const [[row, col], pick] = useState<[number, number]>([1, 0]);
  const open = DEAL[row]!;
  const cell = open.cells[col]!;
  return (
    <section aria-labelledby="table-title" className={SECTION_Y}>
      <Shell>
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-12">
          <h2 id="table-title" className={clsx(H2, "max-w-[17ch]")}>
            Contract analysis AI reads one at a time.{" "}
            <span className="block">
              <Soft>A table holds the deal.</Soft>
            </span>
          </h2>
          <p className={clsx(LEDE, "max-w-[44ch] lg:pb-1")}>
            When you have thirty contracts and the same questions for each, use a review table. Your team fills it in by hand, and every answer keeps its page, who gave it, and whether it&rsquo;s been reviewed.
          </p>
        </div>
        <div className="site-card mt-10 overflow-hidden rounded-xl">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-left">
              <thead>
                <tr>
                  <th scope="col" className="sticky left-0 z-[1] w-[27%] bg-paper px-5 py-4 text-[14px] font-normal text-muted max-sm:w-[150px] sm:px-8">
                    Northgate, 4 of 31
                  </th>
                  {ASKED.map((q) => (
                    <th key={q} scope="col" className="px-4 py-4 text-[14px] font-normal text-muted">
                      {q}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {DEAL.map((d, r) => (
                  <tr key={d.contract} className="border-t border-line">
                    <th scope="row" className="sticky left-0 z-[1] bg-paper px-5 py-2 text-[15.5px] leading-[1.35] font-medium tracking-[-0.012em] text-ink sm:px-8">
                      {d.contract}
                    </th>
                    {d.cells.map((c, i) => {
                      const on = r === row && i === col;
                      return (
                        <td key={i} className="p-1.5">
                          <button
                            type="button"
                            aria-pressed={on}
                            onClick={() => pick([r, i])}
                            className={clsx(
                              "flex min-h-[58px] w-full flex-col justify-center rounded-md px-3 text-left transition-colors focus-visible:outline-2 focus-visible:outline-cta",
                              on ? "bg-cta text-white" : "hover:bg-surface",
                            )}
                          >
                            <span className={clsx("text-[17px] font-medium tracking-[-0.015em]", !on && "text-ink")}>{c.answer}</span>
                            <span className={clsx("text-[13px]", on ? "text-white" : c.state ? "text-warn" : "text-muted")}>
                              Page {c.page}
                              {c.state ? `, ${c.state.toLowerCase()}` : null}
                            </span>
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div aria-live="polite" className="border-t border-line bg-[#f6f9fe] px-5 py-7 sm:px-8 sm:py-9">
            <p className="text-[15px] text-ink-2">
              {open.contract}, page {cell.page}
            </p>
            <p className="mt-3 max-w-[56ch] font-serif text-[21px] leading-[1.5] text-ink sm:text-[25px]">
              {cell.passage.map((t, i) => (
                <Fragment key={i}>{i === 1 ? <mark className="rounded-xs bg-warn-soft px-0.5 text-ink shadow-[0_0_0_1px_var(--warn-line)]">{t}</mark> : t}</Fragment>
              ))}
            </p>
            <p className="mt-4 text-[14px] text-muted">
              Answered by {open.by}. {cell.state ? "Needs review." : "Reviewed."}
            </p>
          </div>
        </div>
        <SampleNote>A sample deal. If the words behind an answer change later, its cell asks to be reviewed again. The table downloads as CSV or Excel.</SampleNote>
      </Shell>
    </section>
  );
}
