import { BellRing, CircleCheck, Eye, FilePen, Fingerprint, Send, type LucideIcon } from "lucide-react";
import { AGREEMENTS, SIGNING_RECORD, type AgreementStatus } from "./sample-data";
import { BoardColumn, InertButton, ModuleScreen, PageHeader, Panel, StatusTag, type Tone } from "./shared";

const STATUS: Record<AgreementStatus, { label: string; icon: LucideIcon; tone: Tone }> = {
  draft: { label: "Draft", icon: FilePen, tone: "neutral" },
  sent: { label: "Sent", icon: Send, tone: "progress" },
  viewed: { label: "Viewed", icon: Eye, tone: "attention" },
  signed: { label: "Signed", icon: CircleCheck, tone: "good" },
};

const ORDER: AgreementStatus[] = ["draft", "sent", "viewed", "signed"];

/** Agreements: what was sent for signature and where each one stands, with a signed one's record. */
export function AgreementsScreen() {
  return (
    <ModuleScreen>
      <PageHeader
        title="Agreements"
        purpose="Engagement letters, fee agreements and NDAs sent for signature, with a record of every step."
        action="Send an agreement"
        icon={Send}
      />

      <section aria-labelledby="agreements-board" className="flex flex-col gap-3">
        <h2 id="agreements-board" className="text-body font-medium tracking-headline">
          By status
        </h2>
        <div className="grid gap-3 @xl:grid-cols-2 @4xl:grid-cols-4">
          {ORDER.map((status) => {
            const s = STATUS[status];
            const items = AGREEMENTS.filter((a) => a.status === status);
            return (
              <BoardColumn key={status} title={s.label} count={items.length} icon={s.icon}>
                {items.map((a) => (
                  <li key={`${a.name}-${a.client}`} className="flex flex-col gap-3 rounded-control border border-border bg-card p-3">
                    <div className="flex flex-col gap-1">
                      <p className="text-small font-medium">{a.name}</p>
                      <p className="text-caption text-muted-foreground">{a.client}</p>
                    </div>
                    <StatusTag tone={s.tone} icon={s.icon} label={s.label} className="self-start" />
                    <dl className="flex flex-col gap-1 text-caption">
                      <div className="flex justify-between gap-2">
                        <dt className="text-muted-foreground">Signers</dt>
                        <dd>{a.signers}</dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-muted-foreground">Sent</dt>
                        <dd>{a.sent}</dd>
                      </div>
                      <div className="flex justify-between gap-2">
                        <dt className="text-muted-foreground">Next reminder</dt>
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
          <p className="flex items-center gap-2 text-small">
            <Fingerprint aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            <span>
              Document fingerprint <span className="text-muted-foreground">{SIGNING_RECORD.fingerprint}</span>, unchanged since signing
            </span>
          </p>
          <ol className="flex flex-col border-t border-border">
            {SIGNING_RECORD.events.map((e) => (
              <li
                key={e.what}
                className="flex flex-col gap-1 border-b border-border py-3 last:border-b-0 @2xl:flex-row @2xl:items-baseline @2xl:gap-4"
              >
                <span className="text-small font-medium @2xl:w-56 @2xl:shrink-0">{e.what}</span>
                <span className="text-small text-muted-foreground @2xl:w-32 @2xl:shrink-0">{e.when}</span>
                <span className="min-w-0 text-small break-words text-muted-foreground">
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
