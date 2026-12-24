import { certifiedBy, consultLine, FEE_MODELS, placeLine, practiceLabel, studentLine, termLabel, type ProfileCopy } from "@spector/core";
import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { meetList } from "@/components/directory/person";
import { PrintButton } from "@/components/report/print-button";
import type { PastCopy } from "@/server/member-profiles";
import { photoSrc } from "./profile-card";

/*
 * One version of a person's page as they published it (S7), on paper: what it said, its address and the days it was up.
 * Black on white whatever the theme, as it prints.
 */

const dayIn = (iso: string, timeZone: string) => new Date(iso).toLocaleDateString("en-US", { dateStyle: "long", timeZone });
const momentIn = (iso: string, timeZone: string) => new Date(iso).toLocaleString("en-US", { dateStyle: "long", timeStyle: "short", timeZone });

/** "Since December 24, 2026", "December 20, 2026 to December 24, 2026", or the one day it was up. */
export function upFor(c: Pick<PastCopy, "from" | "until">, timeZone: string): string {
  const from = dayIn(c.from, timeZone);
  if (!c.until) return `Since ${from}`;
  const until = dayIn(c.until, timeZone);
  return from === until ? from : `${from} to ${until}`;
}

export function CopyRecord({ copy, timezone, address }: { copy: PastCopy & { content: ProfileCopy }; timezone: string; address: string }) {
  const c = copy.content;
  const student = c.kind === "student";
  const said: [string, ReactNode][] = [
    ["Headline", c.headline],
    ["About", c.bio],
    ["Experience", c.experience?.map((e, i) => <Entry key={i} title={e.title} line={[e.place, e.years].filter(Boolean).join(", ")} more={e.detail} />)],
    [student ? "Interests" : "Practice areas", c.practiceAreas?.map(practiceLabel).join(", ")],
    ["Skills", c.skills?.join(", ")],
    ["Available", student ? (c.term ? termLabel(c.term) : "Any time") : null],
    ["Certifications", c.certifications?.map((x, i) => <Entry key={i} title={[x.field, x.year].filter(Boolean).join(", ")} line={certifiedBy(x)} />)],
    ["First consultation", consultLine(c.consultFee, c.consultMinutes)],
    ["Charges", c.feeModels ? FEE_MODELS.filter((f) => c.feeModels!.includes(f.id)).map((f) => f.label).join(", ") : null],
    ["Meets", meetList(c.meets)],
    ["Languages", c.languages?.join(", ")],
    ["Office", [c.street, placeLine(c.city, c.state)].filter(Boolean).join(", ")],
    ["Phone", c.phone],
    ["Email", c.email],
  ];
  return (
    <div className="min-h-dvh bg-desk py-6 print:min-h-0 print:bg-white print:py-0">
      <style>{"@page { margin: 0.75in; }"}</style>
      <div className="mx-auto mb-4 flex max-w-[816px] items-center gap-3 px-3 print:hidden">
        <Link href="/settings/profile/copies" className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
          <ChevronLeft aria-hidden className="size-4" />
          Versions you&apos;ve published
        </Link>
        <span className="ml-auto" />
        <PrintButton />
      </div>
      <article className="mx-auto max-w-[816px] bg-white px-6 py-10 text-black shadow-[0_1px_3px_rgb(14_20_34/0.10),0_8px_24px_rgb(14_20_34/0.06)] sm:px-[72px] sm:py-[64px] print:max-w-none print:p-0 print:shadow-none">
        <header className="flex items-start gap-5 border-b-2 border-black pb-5">
          {c.photo ? (
            // eslint-disable-next-line @next/next/no-img-element -- the person's own photo behind the app's own route
            <img src={photoSrc(c.photo)} alt="" width={72} height={72} className="size-[72px] shrink-0 rounded-full object-cover" />
          ) : null}
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold">{c.name}</h1>
            <p className="mt-0.5 text-base">{student ? studentLine(c.school, c.schoolYear) : [c.title, c.firm].filter(Boolean).join(", ")}</p>
          </div>
        </header>
        <dl className="grid grid-cols-[7rem_minmax(0,1fr)] gap-x-4 gap-y-1.5 border-b border-neutral-400 py-4 text-sm sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-x-6 print:grid-cols-[9rem_minmax(0,1fr)]">
          <dt className="text-neutral-600">Address</dt>
          <dd className="wrap-anywhere">{address.replace(/^https?:\/\//, "")}</dd>
          <dt className="text-neutral-600">Went up</dt>
          <dd>{momentIn(copy.from, timezone)}</dd>
          <dt className="text-neutral-600">Came down</dt>
          <dd>{copy.until ? momentIn(copy.until, timezone) : "Still up"}</dd>
          <dt className="text-neutral-600">Who could see it</dt>
          <dd>{copy.visibility === "link" ? "Anyone with its link" : student ? "Firms on Spector, and anyone with its link" : "Everyone"}</dd>
        </dl>
        <dl className="mt-5 flex flex-col gap-5 text-[15px] leading-6">
          {said.map(([label, value]) =>
            value && (!Array.isArray(value) || value.length > 0) ? (
              <div key={label} className="break-inside-avoid-page">
                <dt className="text-sm text-neutral-600">{label}</dt>
                <dd className="mt-0.5 whitespace-pre-line">{value}</dd>
              </div>
            ) : null,
          )}
        </dl>
        <footer className="mt-8 border-t border-neutral-400 pt-3 text-xs leading-5 text-neutral-600">
          Saved by Spector when it was published.{student ? "" : " The page also showed the bar admissions Spector had checked and the sentences some states ask for."}
        </footer>
      </article>
    </div>
  );
}

function Entry({ title, line, more }: { title: string; line: string; more?: string }) {
  return (
    <span className="mb-2 block last:mb-0">
      <span className="block font-medium">{title}</span>
      {line ? <span className="block">{line}</span> : null}
      {more ? <span className="block">{more}</span> : null}
    </span>
  );
}
