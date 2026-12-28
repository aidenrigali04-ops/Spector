import type { Metadata } from "next";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui";
import { memberLinkDepsFromEnv, memberLinks, MEMBER_LINK_MAX } from "@/lib/connector/member-links";
import { connectorOn } from "@/lib/connector/settings";
import { getViewer } from "@/server/viewer";
import { SettingsHeader } from "../settings-ui";
import { AssistantLinks } from "./assistant-links";

export const metadata: Metadata = { title: "Assistants" };

/** Settings, Assistants: the member's own links for ChatGPT, Claude and Cursor (the Spector connector). */
export default function AssistantsSettingsPage() {
  return (
    <>
      <SettingsHeader title="Assistants">
        Add Spector to ChatGPT, Claude or Cursor. Your assistant checks its drafts with Spector, and each check is saved to your history. A link is yours alone and works as you.
      </SettingsHeader>
      <Suspense fallback={<Skeleton className="h-40 w-full rounded-lg" />}>
        <Links />
      </Suspense>
    </>
  );
}

async function Links() {
  const viewer = await getViewer();
  if (!connectorOn(process.env)) return <p className="rounded-lg border border-line bg-card px-4 py-3.5 text-sm text-muted">Spector for assistants isn&rsquo;t turned on here yet.</p>;
  const links = await memberLinks(memberLinkDepsFromEnv(), { userId: viewer.id, firmId: viewer.firm.id });
  return (
    <AssistantLinks
      max={MEMBER_LINK_MAX}
      timeZone={viewer.firm.timezone}
      initial={links.map((l) => ({ id: l.id, madeAt: l.issuedAt.toISOString(), lastUsedAt: l.lastUsedAt?.toISOString() ?? null }))}
    />
  );
}
