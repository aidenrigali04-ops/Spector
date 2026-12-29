import "server-only";
import { CLIENT_PROPERTIES, customFilterProperties, MATTER_PROPERTIES, MATTER_STATUS_OPTIONS, PERSON_PROPERTIES, type FilterOption, type FilterProperty } from "@spector/core";
import { aiFeatureOn } from "@/lib/ai-features";
import { clientFacets } from "./clients";
import { indexProperties } from "./custom-properties";
import { firmSegments, type RecordObject } from "./filters";
import { matterFacets } from "./matters";

/*
 * What a list can be filtered by, for turning words into its filters (packages/brain/src/features/clients/filters.ts):
 * the same properties its More menu offers, each with every value it has at this firm, as whoever is asking sees them.
 * Names of values only. None of the firm's records are read.
 */

/** Whether a list's search box can turn words into filters. */
export const canFilterInWords = (): boolean => aiFeatureOn(process.env, "clients-filters");

/** As many values as a property is given with. A firm's segments can run to hundreds; its people and practice areas don't. */
const OPTIONS_MAX = 200;

export async function wordsFilters(object: RecordObject): Promise<FilterProperty[]> {
  const [clients, matters, segments, own] = await Promise.all([object === "client" ? clientFacets() : null, object === "person" ? null : matterFacets(), firmSegments(object), indexProperties(object)]);
  const members = clients?.attorneys ?? matters?.leads ?? [];
  const areas = (names: readonly string[] = []) => names.map((p): FilterOption => ({ value: p, label: p }));
  const me: FilterOption = { value: "me", label: "Me" };
  const options = (p: FilterProperty, who: readonly FilterOption[]): readonly FilterOption[] | undefined => {
    switch (p.type) {
      case "member":
        return [me, ...who];
      case "matter":
        // What a client's matters are in, which can be more than its clients are.
        return [...MATTER_STATUS_OPTIONS, ...areas(matters?.practices)];
      case "segment":
        return segments.map((s) => ({ value: s.id, label: s.name }));
      case "choice":
        return p.options ?? areas((clients ?? matters)?.practices);
      default:
        return p.options;
    }
  };
  const of = (who: readonly FilterOption[]) => (p: FilterProperty): FilterProperty => {
    const listed = options(p, who)?.slice(0, OPTIONS_MAX);
    return listed ? { ...p, options: listed } : p;
  };
  const its = { client: CLIENT_PROPERTIES, person: PERSON_PROPERTIES, matter: MATTER_PROPERTIES }[object];
  // One with no values to choose from can't be asked for.
  return [...its.map(of(members)), ...customFilterProperties(own.defs).map(of(own.members))].filter((p) => !(["choice", "segment"].includes(p.type) && !p.options?.length));
}
