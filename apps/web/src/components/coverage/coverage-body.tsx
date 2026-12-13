import { PageBody, PageIntro } from "@/components/shell/page-body";
import { ResultBadge } from "@/components/results/result-badge";
import { UNFINISHED_WORD, type ResultStatus } from "@/components/results/results";
import { Card, CardBody, CardHeader, CardTitle, StatusBadge } from "@/components/ui";
import type { StatusKind } from "@/components/ui/status-badge";
import type { CoverageFacts } from "@/lib/coverage-facts";
import { NOT_A_CITATOR } from "@spector/core";
import { Info } from "lucide-react";
import type { ReactNode } from "react";

export const FIXTURE_LINE =
  "This copy of Spector uses recorded data for testing. Its results are not real checks.";
export const FIXTURE_TEXT_LINE =
  "This copy uses recorded data. Nothing is sent to outside services.";

const INTRO =
  "Spector finds the case citations in a brief and checks each one against public court records. It shows what it compared and why. A person still needs to read the cases.";

const CHECKS = [
  "The case exists at the volume and page cited.",
  "The case name, year and court match the record.",
  "A pin cite falls inside the case.",
  "Quoted words appear in the opinion.",
  "The case supports what the brief cites it for.",
  "Signs the case was overruled or questioned.",
];

const RESULTS: { status: StatusKind | "unfinished"; meaning: string }[] = [
  { status: "verified", meaning: "Every check that ran passed." },
  {
    status: "review",
    meaning: "A check couldn't decide, or found something a person should read.",
  },
  { status: "not_found", meaning: "No case was found at that citation." },
  {
    status: "mismatch",
    meaning: "The case exists, but a detail doesn't match: the name, year, court, page or a quote.",
  },
  { status: "unchecked", meaning: "Spector didn't check it. See below." },
  { status: "unfinished", meaning: "The check stopped before reaching it." },
];

const NOT_CHECKED = [
  "Statutes, regulations, court rules and record cites. They are listed and marked Unchecked.",
  "Star-page, paragraph and footnote pin cites.",
  "Quotes of fewer than four words.",
  "Every way a later court may have limited or questioned a case.",
];

const UNFINISHED: ResultStatus = { kind: "unfinished", word: UNFINISHED_WORD };

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);

/** A titled flat panel. The panel title is an h2 under the frame's h1. */
function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">{title}</CardTitle>
      </CardHeader>
      <CardBody>{children}</CardBody>
    </Card>
  );
}

function List({ items }: { items: ReactNode[] }) {
  return (
    <ul className="flex max-w-prose list-disc flex-col gap-2 pl-5 text-sm marker:text-muted">
      {items.map((item, i) => (
        <li key={i}>{item}</li>
      ))}
    </ul>
  );
}

/**
 * Where there is no check store (a deployment without the hosted database): no History, and each check's run (its
 * text and results) stays where it ran, with nothing that removes it yet.
 */
export const NO_HISTORY_LINE =
  "This site has no History yet. Each check's text and results are kept where the check ran, and Spector doesn't delete them yet.";

/**
 * How long a check is kept: until deleted, or removed once past the retention period. The removal runs when checks
 * are next used (at most hourly), so it is never promised for the exact day.
 */
const keptUntil = (days: number) =>
  `It stays until you delete it, or is removed once it is more than ${days} ${plural(days, "day", "days")} old, the next time checks are used.`;

/** A local check store: the check, with its text and results, on this computer. */
export function localKeptLine(days: number): string {
  return `A copy of each check, with the document's text and its results, stays on this computer for History. ${keptUntil(days)}`;
}

/** With the hosted firm database: a signed-in member's checks, with their text and results, are kept for History. */
export function membersKeptLine(days: number): string {
  return `When you're signed in, each check you run is kept, with the document's text and its results, so you can open it in History. ${keptUntil(days)}`;
}

/**
 * "What Spector checks": what is checked, what the results mean, what is not checked, the limits, and
 * where a brief's text goes (by role, never by brand). Open to a visitor; the facts come from the server.
 */
export function CoverageBody({ max, cap, days, fixture, history, membersKept }: CoverageFacts) {
  return (
    <PageBody>
      {fixture ? (
        <p role="note" className="flex items-center gap-2 text-xs text-muted">
          <Info aria-hidden className="size-3.5 shrink-0" />
          {FIXTURE_LINE}
        </p>
      ) : null}
      <PageIntro description={<span className="block max-w-prose">{INTRO}</span>} />
      <Section title="What it checks">
        <p className="mb-3 text-sm text-muted">For each case citation:</p>
        <List items={CHECKS} />
        <p className="mt-3 max-w-prose text-sm text-muted">{NOT_A_CITATOR}</p>
      </Section>
      <Section title="What the results mean">
        <ul className="flex flex-col gap-3">
          {RESULTS.map(({ status, meaning }) => (
            <li
              key={status}
              data-result-row=""
              className="flex flex-col gap-1 @xl:flex-row @xl:items-center @xl:gap-4"
            >
              <span className="flex shrink-0 @xl:w-36">
                {status === "unfinished" ? (
                  <ResultBadge status={UNFINISHED} />
                ) : (
                  <StatusBadge status={status} />
                )}
              </span>
              <span className="max-w-prose text-sm">{meaning}</span>
            </li>
          ))}
        </ul>
      </Section>
      <Section title="What it doesn't check">
        <List items={NOT_CHECKED} />
      </Section>
      <Section title="Limits">
        <List
          items={[
            `Up to ${max} ${plural(max, "citation", "citations")} per check. The rest are marked Unchecked.`,
            "Files up to 4 MB: PDF, Word or plain text.",
            `Up to ${cap} ${plural(cap, "check", "checks")} a day.`,
            'A correct citation can be marked Mismatch when its case name is shortened differently from the record, for example "Univ. of Cal." for "Regents of the University of California". This is estimated at 1 to 2% of real citations; it has not been measured.',
            "The list of overruled cases ends in June 2022. Later signs come from a search that reads up to 10 results.",
          ]}
        />
      </Section>
      <Section title="Where your text goes">
        {fixture ? (
          <p className="max-w-prose text-sm">{FIXTURE_TEXT_LINE}</p>
        ) : (
          <List
            items={[
              "To look up each citation, Spector sends the citation and case name to a public case-law database.",
              "To compare the brief with the opinions, it sends the sentences that cite each case, with passages from those opinions, to AI model providers.",
              membersKept ? membersKeptLine(days) : history ? localKeptLine(days) : NO_HISTORY_LINE,
            ]}
          />
        )}
      </Section>
    </PageBody>
  );
}
