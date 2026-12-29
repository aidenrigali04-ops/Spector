import "server-only";
import { feeLinesIn, partyNames, readableBody, type PMDoc } from "@spector/core/agreements";
import { passagesOf, plainPassage, type DocJSON, type DocPassage } from "@spector/core/docs";
import { viewOnly } from "@/server/crm/view-only";
import { asViewer } from "@/server/sql";
import { getAgreementOn, type AgreementDetail } from "./queries";

/*
 * A draft as Spector reads it to help write it (AI in Agreements): read as the person asking, from the last save, with
 * each value where the text has its variable and each signer's field as what it is. Never what someone put in a field.
 */

export interface DraftRead {
  agreement: AgreementDetail;
  /** Its text, block for block as it was saved. */
  content: DocJSON;
  /** The same as passages, and after the last of them what its fee tables say. */
  passages: DocPassage[];
}

/** Null when it isn't there for them, or is in the trash. `bar`: they may read it and not change it, or it has been sent. */
export async function draftToRead(id: string): Promise<DraftRead | { bar: "sent" | "view" } | null> {
  const agreement = await asViewer((q, viewer) => getAgreementOn(q, viewer, id));
  if (!agreement || agreement.deleted_at) return null;
  if (agreement.status !== "draft") return { bar: "sent" };
  if (await (agreement.matter_id ? viewOnly("matter", agreement.matter_id) : viewOnly("client", agreement.client_id))) return { bar: "view" };
  const body: PMDoc = agreement.content;
  const content = readableBody(body, agreement.variables, partyNames(agreement.recipients)) as DocJSON;
  const passages = passagesOf(content);
  return { agreement, content, passages: [...passages, ...feeLinesIn(body, agreement.variables).map((line, i) => plainPassage(passages.length + i, line, "Fee table"))] };
}
