"use client";

import Link from "next/link";
import type { AccessPage, Grant } from "@/server/access";
import { Badge, Button } from "../ui";
import { ACCESS_COPY, LevelSelect, MyRequestRow, RequestRow, ShareForm, ShareRow, StillTheirs, untilWords, useAccessStep } from "./access-ui";

const LIST = "flex flex-col divide-y divide-line rounded-md border border-line bg-card";
const HOW: Record<Grant["how"], string> = {
  lead: "Lead",
  member: "Team",
  share: "Shared",
  client_share: "Client shared",
  cover: "Cover",
};

/** Settings → Access: requests for you, your own, what's shared with you, and (owners and admins) the review. */
export function AccessSettings({ page, firmId, timeZone }: { page: AccessPage; firmId: string; timeZone: string }) {
  return (
    <div className="flex flex-col gap-8">
      <Section id="access-for-you" title="Asked of you">
        {page.forYou.length === 0 ? (
          <Empty>No one is waiting on you.</Empty>
        ) : (
          <ul className={LIST}>
            {page.forYou.map((r) => (
              <RequestRow key={r.id} request={r} timeZone={timeZone} showMatter />
            ))}
          </ul>
        )}
      </Section>

      <Section id="access-shared-with-you" title="Shared with you">
        {page.myShares.length === 0 ? (
          <Empty>Nothing is shared with you beyond your own teams.</Empty>
        ) : (
          <ul className={LIST}>
            {page.myShares.map((s) => (
              <ShareRow key={s.id} share={s} timeZone={timeZone} canEnd={false} record={s.matterLabel ?? s.clientName ?? "A record"} />
            ))}
          </ul>
        )}
      </Section>

      <Section id="access-mine" title="Your requests">
        {page.mine.length === 0 ? (
          <Empty>You haven&apos;t asked for access.</Empty>
        ) : (
          <ul className={LIST}>
            {page.mine.map((r) => (
              <MyRequestRow key={r.id} request={r} timeZone={timeZone} />
            ))}
          </ul>
        )}
      </Section>

      {page.review ? <Review review={page.review} firmId={firmId} timeZone={timeZone} /> : null}
    </div>
  );
}

function Review({ review, firmId, timeZone }: { review: NonNullable<AccessPage["review"]>; firmId: string; timeZone: string }) {
  const { busy, run } = useAccessStep();
  const last = review.last
    ? `Last confirmed ${new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone }).format(new Date(review.last.at))} by ${review.last.by} (${review.last.count} ${review.last.count === 1 ? "grant" : "grants"}).`
    : "Not confirmed yet.";
  return (
    <>
      <Section id="access-share-client" title="Share a client">
        <p className="text-sm text-muted">A client share opens every team-only matter of that client, to work on or to view. Walled matters stay closed.</p>
        <ShareForm target={{ op: "share_client" }} people={review.people} clients={review.clients} />
      </Section>

      <Section
        id="access-review"
        title="Who can see what"
        action={
          <Button size="sm" variant="primary" disabled={busy} onClick={() => run({ op: "review", firm_id: firmId }, ACCESS_COPY.reviewed)}>
            Confirm this list
          </Button>
        }
      >
        <p className="text-sm text-muted">
          Everyone beyond the firm-wide default: matter teams, shares and cover. End what shouldn&apos;t be there, then confirm the
          list. {last}
        </p>
        {review.grants.length === 0 ? (
          <Empty>Every matter is open to the whole firm.</Empty>
        ) : (
          <div className="overflow-x-auto rounded-md border border-line bg-card">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted">
                <tr className="border-b border-line">
                  <th className="px-3 py-2 font-medium">Person</th>
                  <th className="px-3 py-2 font-medium">Matter or client</th>
                  <th className="px-3 py-2 font-medium">How</th>
                  <th className="px-3 py-2 font-medium">What they can do</th>
                  <th className="px-3 py-2 font-medium">Until</th>
                  <th className="px-3 py-2 font-medium">Granted by</th>
                  <th className="px-3 py-2">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {review.grants.map((g) => (
                  <GrantRow key={g.key} grant={g} people={review.people} timeZone={timeZone} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>
    </>
  );
}

function GrantRow({ grant, people, timeZone }: { grant: Grant; people: { id: string; name: string }[]; timeZone: string }) {
  const { busy, run } = useAccessStep();
  return (
    <tr>
      <td className="px-3 py-2 font-medium text-ink">{grant.person}</td>
      <td className="px-3 py-2">
        <Link href={grant.recordHref} className="text-ink-2 hover:underline">
          {grant.record}
        </Link>
        {grant.shareId && grant.left ? <StillTheirs shareId={grant.shareId} person={grant.person} left={grant.left} people={people.filter((p) => p.id !== grant.personId)} /> : null}
      </td>
      <td className="px-3 py-2">
        <Badge tone={grant.how === "lead" || grant.how === "member" ? "neutral" : "warn"}>{HOW[grant.how]}</Badge>
      </td>
      <td className="px-3 py-2 text-muted">
        {grant.shareId && grant.level ? <LevelSelect shareId={grant.shareId} person={grant.person} record={grant.record} level={grant.level} /> : grant.how === "cover" ? "—" : ACCESS_COPY.level.member}
      </td>
      <td className="px-3 py-2 text-muted">{grant.how === "lead" || grant.how === "member" ? "—" : untilWords(grant.until, timeZone)}</td>
      <td className="px-3 py-2 text-muted">{grant.grantedBy ?? "—"}</td>
      <td className="px-3 py-2 text-right">
        {grant.shareId ? (
          <Button size="xs" variant="ghost" disabled={busy} onClick={() => run({ op: "revoke", grant_id: grant.shareId as string }, ACCESS_COPY.revoked)} aria-label={`End share of ${grant.record} with ${grant.person}`}>
            End share
          </Button>
        ) : null}
      </td>
    </tr>
  );
}

function Section({ id, title, action, children }: { id: string; title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <h2 id={id} className="text-sm font-semibold text-ink">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-sm text-muted">{children}</p>;
}
