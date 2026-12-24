import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { SpectorWordmark } from "@/components/brand/logos";
import { staffPagesOpen } from "@/lib/internal-pages";
import { barLookup } from "@/lib/bar-lookup";
import { currentMember } from "@/lib/member";
import { barAdmissionsToCheck } from "@/server/directory";
import { stateName } from "@/components/directory/person";
import { Decide } from "./decide";

export const metadata: Metadata = { title: "Bar admissions to check", robots: { index: false, follow: false } };

/** Spector's staff: bar admissions waiting to be checked by hand against each state bar's own lookup (S4). */
export default function BarAdmissionsPage() {
  return (
    <div className="min-h-dvh bg-desk px-6 py-10">
      <main className="mx-auto max-w-[60rem]">
        <SpectorWordmark size={22} />
        <h1 className="mt-6 text-xl font-semibold">Bar admissions to check</h1>
        <p className="mt-1 max-w-[65ch] text-sm text-muted">
          Look each one up on the state bar&rsquo;s own site. Verify it only when the name, the number and an active status all match. Verifying puts the lawyer in the public directory.
        </p>
        <Suspense fallback={<p className="mt-8 text-sm text-muted">Loading…</p>}>
          <Queue />
        </Suspense>
      </main>
    </div>
  );
}

async function Queue() {
  await connection();
  if (!staffPagesOpen(process.env, await currentMember())) notFound();
  const waiting = await barAdmissionsToCheck();
  if (waiting.length === 0) return <p className="mt-8 rounded-lg border border-line bg-paper p-6 text-sm text-muted">Nothing to check.</p>;
  return (
    <ul className="mt-8 flex flex-col gap-3">
      {waiting.map((a) => ({ ...a, lookup: barLookup(a.state) })).map(({ lookup, ...a }) => (
        <li key={a.id} className="flex flex-wrap items-start justify-between gap-6 rounded-lg border border-line bg-paper p-5 text-sm">
          <div>
            <h2 className="text-base font-medium text-ink">{a.name}</h2>
            <p className="mt-1 text-ink">
              {stateName(a.state)}, bar number {a.barNumber}
              {a.admittedYear ? `, admitted ${a.admittedYear}` : ""}
            </p>
            <p className="mt-1 text-muted">
              {a.email}, sent {new Date(a.submittedAt).toLocaleDateString("en-US", { dateStyle: "medium", timeZone: "UTC" })}
            </p>
            <a href={lookup.href} target="_blank" rel="noreferrer" className="mt-2 inline-block font-medium text-cta-ink underline-offset-4 hover:underline">
              {lookup.as === "ask" ? `Ask ${stateName(a.state)}'s bar` : `${lookup.official ? "Open" : "Find"} ${stateName(a.state)}'s ${lookup.as === "list" ? "list of lawyers" : "lawyer search"}`}
              <span className="sr-only">, in a new tab</span>
            </a>
          </div>
          <Decide id={a.id} name={a.name} />
        </li>
      ))}
    </ul>
  );
}
