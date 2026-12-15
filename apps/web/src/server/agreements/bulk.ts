import "server-only";
import { sendProblems, type AgreementActionInput, type Exclusion } from "@spector/core/agreements";
import type { Queryable } from "@spector/db";
import { rows } from "../sql";
import { AgreementNotFound, createAgreementOn, getAgreementOn, type AgreementReader } from "./queries";

/*
 * Bulk send's first step, as PandaDoc's: one template, a draft for each of several clients, each filled from its
 * own record. All in one transaction, so it's all or none; a client the reader can't see (removed, another
 * firm's, behind every wall) refuses the lot before anything is made. Sending stays one agreement at a time
 * through send_agreement, which a lawyer approves.
 */

export interface BulkDraft {
  client_id: string;
  client_name: string;
  agreement_id: string;
  title: string;
  /** Who signs for the client, when the record has a contact with an email. */
  client_signer: string | null;
  /** What still stops it being sent; empty when it's ready. */
  problems: string[];
  /** Kinds of document e-sign law excludes that it reads like, for the lawyer to decide on before sending. */
  exclusions: Exclusion[];
}

export async function createForClientsOn(
  q: Queryable,
  reader: AgreementReader,
  input: AgreementActionInput<"create_agreements_for_clients">,
): Promise<{ agreements: BulkDraft[] }> {
  const ids = [...new Set(input.client_ids.map((id) => id.toLowerCase()))];
  const found = await rows<{ id: string; name: string }>(
    q,
    "select id, name from public.clients where workspace_id = $1 and id = any($2::uuid[]) and deleted_at is null",
    [reader.firm.id, ids],
  );
  if (found.length !== ids.length) {
    const refused = new AgreementNotFound("client");
    refused.message = "One of those clients can't be found (removed, or behind a matter's wall), so nothing was made.";
    throw refused;
  }
  const nameOf = new Map(found.map((c) => [c.id, c.name]));

  const agreements: BulkDraft[] = [];
  // In the order they were picked.
  for (const clientId of ids) {
    const agreementId = await createAgreementOn(q, reader, { template_id: input.template_id, client_id: clientId, matter_id: null });
    const a = await getAgreementOn(q, reader, agreementId);
    if (!a) throw new AgreementNotFound();
    const signer = a.recipients.find((r) => r.role === "signer" && (r.role_key === "client" || r.role_key === "party_a"));
    agreements.push({
      client_id: clientId,
      client_name: nameOf.get(clientId) ?? a.client_name,
      agreement_id: agreementId,
      title: a.title,
      client_signer: signer ? signer.name : null,
      problems: sendProblems({ recipients: a.recipients, fields: a.fields, missing: a.missing, content: a.content }),
      exclusions: a.exclusions,
    });
  }
  return { agreements };
}
