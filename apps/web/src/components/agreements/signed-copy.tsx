import { accessText, EVENT_LABELS, fieldsIn, inPersonText, isOwnParty, reassignedText, RECIPIENT_ROLE_LABELS, stampText, STATUS_INFO } from "@spector/core/agreements";
import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import type { CopyData } from "@/server/agreements/queries";
import { PrintButton } from "../report/print-button";
import { AgreementBody, FilledValue, type BodyValue } from "./agreement-body";
import { roleName } from "./parties";
import { PortalLink } from "./signing/standing";

/*
 * The signed copy, as PandaDoc's downloaded PDF: the agreement exactly as it was sent with what each signer filled
 * in, then the certificate of completion (who, when, from where, and the fingerprints that show the copy is the one
 * that was signed). One page to print or save as PDF; before it's complete, the same page is the audit trail so far.
 * For someone outside the firm (`copy.outside`) it's the agreement and who signed it: no trail, addresses or devices.
 * Opened by that person from their own link (`recipient`), it has no way into the firm's app; opened from the firm's
 * client portal (`portal`), it has the way back to that.
 */

const paper = "mx-auto max-w-[816px] bg-paper px-6 py-10 shadow-[0_1px_3px_rgb(14_20_34/0.10),0_8px_24px_rgb(14_20_34/0.06)] sm:px-[72px] sm:py-[64px] print:max-w-none print:p-0 print:shadow-none";

export function SignedCopy({ copy, timeZone, recipient = false, portal = null }: { copy: CopyData; timeZone: string; recipient?: boolean; portal?: string | null }) {
  const { agreement: a, sent, firm, outside } = copy;
  const complete = a.status === "completed";
  const fields = fieldsIn(sent.content);
  const roleLabels = Object.fromEntries(fields.map((f) => [f.role, roleName(f.role)]));
  const values = Object.fromEntries(a.values.map((v) => [v.field_id, v as BodyValue]));
  const { round, sentHash } = latestRound(a);
  const at = (iso: string | null) => (iso ? stampText(iso, timeZone) : "—");

  return (
    <div className="min-h-dvh bg-desk py-6 print:bg-paper print:py-0">
      <div className="mx-auto mb-4 flex max-w-[816px] items-center gap-3 px-3 print:hidden">
        {portal ? <PortalLink href={portal} className="inline-flex min-h-11 shrink-0 items-center gap-1 text-sm text-muted hover:text-ink" shortens /> : null}
        {recipient ? (
          <h1 className="min-w-0 truncate text-sm font-medium text-ink">{a.title}</h1>
        ) : (
          <Link href={`/agreements/${a.id}`} className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink">
            <ChevronLeft aria-hidden className="size-4" />
            {a.title}
          </Link>
        )}
        <span className="ml-auto" />
        <PrintButton />
      </div>
      {recipient ? (
        <p className="mx-auto mb-4 max-w-[816px] px-3 text-xs text-ink-2 print:hidden">
          {firm} copied you in. Everyone has signed: this is the agreement and who signed it. Save it as a PDF to keep a copy.
        </p>
      ) : outside ? (
        <p className="mx-auto mb-4 max-w-[816px] px-3 text-xs text-ink-2 print:hidden">
          For people outside the firm: the agreement and who signed it, without its trail or who else was copied in. Save it as a PDF to
          attach.
        </p>
      ) : null}

      <article aria-label={`${a.title}, as sent`} className={paper}>
        <AgreementBody
          doc={sent.content}
          variables={sent.variables}
          recipients={a.recipients}
          roleLabels={roleLabels}
          draft={false}
          timeZone={timeZone}
          values={values}
        />
      </article>

      <section aria-labelledby="certificate" className={`${paper} mt-6 break-before-page print:mt-0`}>
        <header className="border-b border-line pb-4">
          <p className="text-xs font-medium tracking-wide text-muted uppercase">{firm}</p>
          <h2 id="certificate" className="mt-1 text-xl font-semibold text-ink">
            {complete ? "Certificate of completion" : "Audit trail"}
          </h2>
          {!complete ? (
            <p className="mt-1 text-sm text-ink-2">
              This agreement is {STATUS_INFO[a.status].label.toLowerCase()}, not completed. What follows is its trail so far.
            </p>
          ) : null}
        </header>

        <dl className="mt-4 grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1.5 text-sm">
          <dt className="text-muted">Agreement</dt>
          <dd className="text-ink">{a.title}</dd>
          <dt className="text-muted">Client</dt>
          <dd className="text-ink">
            {a.client_name}
            {a.matter_number ? ` · ${a.matter_number} ${a.matter_title}` : ""}
          </dd>
          <dt className="text-muted">Status</dt>
          <dd className="text-ink">{STATUS_INFO[a.status].label}</dd>
          <dt className="text-muted">Sent</dt>
          <dd className="text-ink">{at(a.sent_at)}</dd>
          {complete ? (
            <>
              <dt className="text-muted">Completed</dt>
              <dd className="text-ink">{at(a.completed_at)}</dd>
            </>
          ) : null}
          {a.status === "voided" ? (
            <>
              <dt className="text-muted">Voided</dt>
              <dd className="text-ink">
                {at(a.voided_at)}
                {a.voided_by_name ? ` by ${a.voided_by_name}` : ""}
              </dd>
            </>
          ) : null}
          <dt className="text-muted">Reference</dt>
          <dd className="font-mono text-xs break-all text-ink-2">{a.id}</dd>
        </dl>

        <h3 className="mt-6 text-sm font-semibold text-ink">Fingerprints (SHA-256)</h3>
        <dl className="mt-2 flex flex-col gap-2 text-xs">
          {sentHash ? (
            <div>
              <dt className="text-muted">The agreement as sent: its text and values</dt>
              <dd className="font-mono break-all text-ink-2">{sentHash}</dd>
            </div>
          ) : null}
          {complete && a.content_hash ? (
            <div>
              <dt className="text-muted">The signed record: the text as sent and everything signers filled in</dt>
              <dd className="font-mono break-all text-ink-2">{a.content_hash}</dd>
            </div>
          ) : null}
        </dl>

        <h3 className="mt-6 text-sm font-semibold text-ink">Recipients</h3>
        <ul className="mt-2 flex flex-col divide-y divide-line border-y border-line">
          {a.recipients.map((r) => {
            const done = [...round].reverse().find((e) => e.recipient_id === r.id && (e.kind === "signed" || e.kind === "approved" || e.kind === "declined"));
            const signature = a.values.find((v) => v.recipient_id === r.id && v.kind === "signature");
            return (
              <li key={r.id} className="grid gap-x-6 gap-y-1 py-3 text-sm break-inside-avoid sm:grid-cols-[1fr_auto]">
                <div className="min-w-0">
                  <p className="font-medium text-ink">
                    {r.name} {outside ? null : <span className="font-normal text-muted">{r.email}</span>}
                  </p>
                  <p className="text-xs text-ink-2">
                    {RECIPIENT_ROLE_LABELS[r.role]}
                    {r.role_key && !isOwnParty(r.role_key) ? ` for ${roleName(r.role_key).toLowerCase()}` : ""} · {recipientStatus(r.status)}
                  </p>
                  <p className="mt-1 text-xs text-muted">
                    {r.viewed_at ? `Opened ${at(r.viewed_at)}` : "Never opened"}
                    {r.completed_at ? ` · ${r.status === "declined" ? "Declined" : r.role === "approver" ? "Approved" : "Signed"} ${at(r.completed_at)}` : ""}
                  </p>
                  {done?.ip ? (
                    <p className="text-xs text-muted">
                      From IP {done.ip}
                      {done.user_agent ? <span className="block truncate text-muted">{done.user_agent}</span> : null}
                    </p>
                  ) : null}
                  {r.decline_reason ? <p className="mt-1 text-xs text-ink-2">Declined: “{r.decline_reason}”</p> : null}
                </div>
                {signature ? (
                  <div className="self-center">
                    <FilledValue value={signature as BodyValue} who={r.name} edge={undefined} label="Signature" timeZone={timeZone} />
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>

        {outside ? null : <h3 className="mt-6 text-sm font-semibold text-ink">Trail</h3>}
        <ol hidden={outside} className="mt-2 flex flex-col text-xs">
          {/* The firm's own review before sending (asking for approval, changes) isn't part of the signing. */}
          {a.events.filter((e) => !e.kind.startsWith("approval_")).map((e) => (
            <li key={e.id} className="grid grid-cols-[11rem_1fr] gap-3 border-b border-line py-1.5 break-inside-avoid">
              <span className="text-muted tabular-nums">{at(e.at)}</span>
              <span className="text-ink">
                {EVENT_LABELS[e.kind] ?? e.kind}
                {e.actor_label ? <span className="text-ink-2"> by {e.actor_label}</span> : null}
                {e.ip ? <span className="text-muted"> · IP {e.ip}</span> : null}
                {e.kind === "reassigned" && reassignedText(e.details) ? <span className="text-ink-2"> · {reassignedText(e.details)}</span> : null}
                {inPersonText(e.kind, e.details) ? <span className="text-ink-2"> · {inPersonText(e.kind, e.details)}</span> : null}
                {accessText(e.kind, e.details) ? <span className="text-ink-2"> · {accessText(e.kind, e.details)}</span> : null}
                {typeof e.details.reason === "string" ? <span className="text-ink-2"> · “{e.details.reason}”</span> : null}
              </span>
            </li>
          ))}
        </ol>

        <p className="mt-6 text-[11px] text-muted">
          Times are in {timeZone}. Each signer consented to sign electronically before signing. Made by Spector for {firm}.
        </p>
      </section>
    </div>
  );
}

/**
 * The trail since the agreement was last sent (a revert and a fresh send start it over; the full trail keeps what
 * came before), and the fingerprint of the text as sent this time.
 */
export function latestRound(a: Pick<CopyData["agreement"], "events" | "status" | "content_hash">) {
  const lastSent = a.events.map((e) => e.kind).lastIndexOf("sent");
  const round = lastSent < 0 ? a.events : a.events.slice(lastSent);
  // Until it completes, the agreement's fingerprint is the sent text's; once complete, the completed step keeps it.
  const sentHash =
    a.status === "completed" ? (round.find((e) => e.kind === "completed")?.details.sent_hash as string | undefined) : a.content_hash;
  return { round, sentHash: sentHash ?? null };
}

function recipientStatus(status: string): string {
  return { pending: "Not sent yet", sent: "Waiting", viewed: "Opened", signed: "Signed", approved: "Approved", declined: "Declined" }[status] ?? status;
}
