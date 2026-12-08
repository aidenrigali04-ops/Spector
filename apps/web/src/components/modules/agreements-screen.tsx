import {
  BellRing,
  CircleCheck,
  Eye,
  FilePen,
  Fingerprint,
  Send,
  type LucideIcon,
} from "lucide-react";
import { AGREEMENTS, SIGNING_RECORD, type AgreementStatus } from "./sample-data";
import { BoardColumn, InertButton, ModuleScreen, PageHeader, Panel } from "./shared";

/* The column heading carries each card's status (icon and word), so the cards don't repeat it. */
const STATUS: Record<AgreementStatus, { label: string; icon: LucideIcon }> = {
  draft: { label: "Draft", icon: FilePen },
  sent: { label: "Sent", icon: Send },
  viewed: { label: "Viewed", icon: Eye },
  signed: { label: "Signed", icon: CircleCheck },
};

const ORDER: AgreementStatus[] = ["draft", "sent", "viewed", "signed"];

/** Agreements: what was sent for signature and where each one stands, with a signed one's record. */
export function AgreementsScreen() {
  return (
    <ModuleScreen>
      <PageHeader
        purpose="Engagement letters, fee agreements and NDAs sent for signature, with a record of every step."
        action="Send an agreement"
        icon={Send}
      />

      <section aria-labelledby="agreements-board" className="flex flex-col gap-3">
        <h2 id="agreements-board" className="text-base font-semibold">
          By status
        </h2>
        <div className="grid gap-3 @xl:grid-cols-2 @4xl:grid-cols-4">
          {ORDER.map((status) => {
            const s = STATUS[status];
            const items = AGREEMENTS.filter((a) => a.status === status);
            return (
              <BoardColumn key={status} title={s.label} count={items.length} icon={s.icon}>
                {items.map((a) => (
                  <li
                    key={`${a.name}-${a.client}`}
                    className="flex flex-col gap-3 rounded-md border border-line bg-card p-3"
                  >
                    <div className="flex flex-col gap-1">
                      <p className="text-sm font-medium">{a.name}</p>
                      <p className="text-xs text-muted">{a.client}</p>
                    </div>
                    <dl className="flex flex-col gap-1 text-xs tabular-nums">
                      <div className="flex justify-between gap-2">
                        <dt className="text-muted">Signers</dt>
                        <dd>{a.signers}</dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-muted">Sent</dt>
                        <dd>{a.sent}</dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-muted">Next reminder</dt>
                        <dd>{a.reminder}</dd>
                      </div>
                    </dl>
                    {status === "sent" || status === "viewed" ? (
                      <InertButton size="sm" variant="ghost" className="self-start">
                        <BellRing aria-hidden />
                        Remind now
                      </InertButton>
                    ) : null}
                  </li>
                ))}
              </BoardColumn>
            );
          })}
        </div>
      </section>

      <Panel
        title="Signing record"
        description={SIGNING_RECORD.name}
        actions={<InertButton size="sm">Download certificate</InertButton>}
      >
        <div className="flex flex-col gap-4">
          <p className="flex items-center gap-2 text-sm">
            <Fingerprint aria-hidden className="size-4 shrink-0 text-muted" />
            <span>
              Document fingerprint <span className="text-muted">{SIGNING_RECORD.fingerprint}</span>,
              unchanged since signing
            </span>
          </p>
          <ol className="flex flex-col border-t border-line">
            {SIGNING_RECORD.events.map((e) => (
              <li
                key={e.what}
                className="flex flex-col gap-1 border-b border-line py-3 last:border-b-0 @2xl:flex-row @2xl:items-baseline @2xl:gap-4"
              >
                <span className="text-sm font-medium @2xl:w-56 @2xl:shrink-0">{e.what}</span>
                <span className="text-sm text-muted @2xl:w-40 @2xl:shrink-0">{e.when}</span>
                <span className="min-w-0 text-sm break-words text-muted">
                  {e.who}
                  {e.ip ? ` · IP ${e.ip}` : ""}
                </span>
              </li>
            ))}
          </ol>
        </div>
      </Panel>
    </ModuleScreen>
  );
}
