"use client";

import type { MatterAccess } from "@/server/access";
import { RequestRow, ShareForm, ShareRow } from "./access-ui";

const LIST = "flex flex-col divide-y divide-line rounded-md border border-line bg-card";

/** Shares for a while, the share form, and requests waiting for the matter's lead. */
export function MatterAccessView({ matterId, access, timeZone }: { matterId: string; access: MatterAccess; timeZone: string }) {
  return (
    <div className="flex flex-col gap-4">
      <section aria-labelledby="matter-shares" className="flex flex-col gap-2">
        <h3 id="matter-shares" className="text-sm font-semibold text-ink">
          Shared for a while
        </h3>
        {access.access === "open" ? (
          <p className="text-sm text-muted">Everyone at the firm sees an open matter, so it needs no shares.</p>
        ) : access.access === "walled" ? (
          <p className="text-sm text-muted">A walled matter isn&apos;t shared. Add people to its team instead.</p>
        ) : access.shares.length === 0 ? (
          <p className="text-sm text-muted">No one outside the team has it.</p>
        ) : (
          <ul className={LIST}>
            {access.shares.map((s) => (
              <ShareRow key={s.id} share={s} timeZone={timeZone} canEnd={access.canDecide} team={access.team.filter((p) => p.id !== s.granteeId)} />
            ))}
          </ul>
        )}
        {access.canDecide && access.access === "team" && access.candidates.length > 0 ? (
          <ShareForm target={{ op: "share_matter", matterId }} people={access.candidates} />
        ) : null}
      </section>
      {access.canDecide ? (
        <section aria-labelledby="matter-requests" className="flex flex-col gap-2">
          <h3 id="matter-requests" className="text-sm font-semibold text-ink">
            Asked for access
          </h3>
          {access.requests.length === 0 ? (
            <p className="text-sm text-muted">No one is waiting.</p>
          ) : (
            <ul className={LIST}>
              {access.requests.map((r) => (
                <RequestRow key={r.id} request={r} timeZone={timeZone} />
              ))}
            </ul>
          )}
        </section>
      ) : null}
    </div>
  );
}
