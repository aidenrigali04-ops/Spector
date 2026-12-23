import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { SpectorWordmark } from "@/components/brand/logos";
import { topicLabel } from "@/components/site/contact/topics";
import { staffPagesOpen } from "@/lib/internal-pages";
import { currentMember } from "@/lib/member";
import { recentSiteInquiries } from "@/server/site-inquiries";

export const metadata: Metadata = { title: "Site requests", robots: { index: false, follow: false } };

/** Spector's staff: "Talk to us" requests from the public site's plans (S1) and letters from its Contact page (S15), newest first. */
export default function InquiriesPage() {
  return (
    <div className="min-h-dvh bg-desk px-6 py-10">
      <div className="mx-auto max-w-[72rem]">
        <SpectorWordmark size={22} />
        <h1 className="mt-6 text-xl font-semibold">Site requests</h1>
        <p className="mt-1 text-sm text-muted">&ldquo;Talk to us&rdquo; from the plans, and letters from the Contact page. Reply by email; nothing is sent from here.</p>
        <Suspense fallback={<p className="mt-8 text-sm text-muted">Loading…</p>}>
          <StaffOnly />
        </Suspense>
      </div>
    </div>
  );
}

async function StaffOnly() {
  await connection();
  if (!staffPagesOpen(process.env, await currentMember())) notFound();
  const rows = await recentSiteInquiries();
  if (rows.length === 0) return <p className="mt-8 rounded-lg border border-line bg-paper p-6 text-sm text-muted">No requests yet.</p>;
  return (
    <div className="mt-8 overflow-x-auto rounded-lg border border-line bg-paper">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-line text-xs text-muted">
          <tr>
            {["Received", "About", "Name", "Email", "Firm", "People", "Message"].map((h) => (
              <th key={h} scope="col" className="px-4 py-2.5 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-b border-line align-top last:border-0">
              <td className="px-4 py-3 whitespace-nowrap text-muted tabular-nums">{new Date(r.createdAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })} UTC</td>
              <td className="px-4 py-3">{r.topic ? topicLabel(r.topic) : `${r.plan} plan`}</td>
              <td className="px-4 py-3 font-medium">{r.name}</td>
              <td className="px-4 py-3">
                <a className="text-cta-ink hover:underline" href={`mailto:${r.email}`}>
                  {r.email}
                </a>
              </td>
              <td className="px-4 py-3">{r.firm ?? "—"}</td>
              <td className="px-4 py-3">{r.teamSize ?? "—"}</td>
              <td className="max-w-[24rem] px-4 py-3 whitespace-pre-wrap text-ink-2">{r.message ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
