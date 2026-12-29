import "server-only";
import { agreementPassages, partyNames, standInsOf, type StandIns, type VariableValues } from "@spector/core/agreements";
import type { DocJSON, DocPassage } from "@spector/core/docs";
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
  /** Where in `passages` the fee tables' lines start: they're no place in the text. */
  fees: number;
  /** What its variables and fields read as in them. */
  stands: StandIns;
  /** The values and names those come from, for the page to find the same words again: its own may be older. */
  reads: { values: VariableValues; roles: Record<string, string> };
}

/** Null when it isn't there for them, or is in the trash. `bar`: they may read it and not change it, or it has been sent. */
export async function draftToRead(id: string): Promise<DraftRead | { bar: "sent" | "view" } | null> {
  const agreement = await asViewer((q, viewer) => getAgreementOn(q, viewer, id));
  if (!agreement || agreement.deleted_at) return null;
  if (agreement.status !== "draft") return { bar: "sent" };
  if (await (agreement.matter_id ? viewOnly("matter", agreement.matter_id) : viewOnly("client", agreement.client_id))) return { bar: "view" };
  const roles = partyNames(agreement.recipients);
  const { content, passages, fees } = agreementPassages(agreement.content, agreement.variables, roles);
  return { agreement, content, passages, fees, stands: standInsOf(agreement.content, agreement.variables, roles), reads: { values: agreement.variables, roles } };
}

/** A value longer than this is a sentence, not a name. */
const NAME_MAX = 80;
/** Who and what it's about, as the firm has them on file, however long: no fix touches a word of one, wherever it's typed. */
export const namesOnFile = ({ client_name, matter_title, recipients, variables }: AgreementDetail): string[] =>
  [client_name, matter_title, ...recipients.map((r) => r.name), ...Object.values(variables).filter((value) => value.length <= NAME_MAX)].filter((name): name is string => Boolean(name));

/** The people and companies it names, as the firm has them on file: none of them is a term. */
export const partiesOnFile = ({ client_name, recipients, variables }: AgreementDetail): string[] =>
  [client_name, ...recipients.map((r) => r.name), ...Object.entries(variables).flatMap(([key, value]) => (key.endsWith(".Name") && key !== "Matter.Name" ? [value] : []))].filter((name): name is string => Boolean(name));
