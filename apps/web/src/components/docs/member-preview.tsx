"use client";

import type { MemberChip } from "@/server/docs/mentions";
import { PreviewLoad } from "../crm/preview-parts";
import { ContactLines } from "../crm/record-parts";
import { summaryStore } from "../crm/summary-store";
import { Avatar } from "../ui";

/*
 * What a person chip opens beside the text (Task 12): the colleague's card, as Google Docs shows one,
 * with their name, title and role at the firm, and their email. Read from /api/docs/mentions/person/[id]
 * as the signed-in person: someone not at their firm reads as unavailable.
 */

const members = summaryStore<MemberChip>(
  (id) => `/api/docs/mentions/person/${encodeURIComponent(id)}`,
);

export function MemberPreview({ id, nonce }: { id: string; nonce: number }) {
  const current = members.useSummary(id, nonce);
  return (
    <PreviewLoad current={current} what="person" onRetry={() => members.retry(id)}>
      {(member) => (
        <div className="flex flex-col gap-5 p-4 md:p-5">
          <div>
            <header className="flex items-start gap-3">
              <Avatar name={member.name} size="lg" className="size-10! text-sm!" />
              <div className="min-w-0 flex-1">
                <h2 className="text-lg leading-tight font-semibold break-words text-ink">
                  {member.name}
                </h2>
                <p className="mt-0.5 text-sm text-ink-2">
                  {member.title ? `${member.title} · ${member.role}` : member.role}
                </p>
              </div>
            </header>
            <ContactLines email={member.email} phone={null} className="mt-3" />
          </div>
        </div>
      )}
    </PreviewLoad>
  );
}
