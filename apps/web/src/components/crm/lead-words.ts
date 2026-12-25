/*
 * What is said when choosing a lead attorney changed who's on a matter's team, or couldn't be done because they
 * wouldn't be able to open the matter.
 */

/** Matters left as they were, with the first few's names. */
export type LeftOut = { ids: string[]; names: string[] };

/** After one matter's lead was chosen. */
export const joinedText = (name: string) => `${name} joined the matter's team as a lead`;

const and = ({ ids, names }: LeftOut) => {
  const others = ids.length - names.length;
  const all = others > 0 ? [...names, `${others.toLocaleString("en-US")} ${others === 1 ? "other" : "others"}`] : names;
  return all.length > 1 ? `${all.slice(0, -1).join(", ")} and ${all.at(-1)}` : (all[0] ?? "");
};
const first = (name: string, left: LeftOut) => `${name} has to be on ${left.ids.length === 1 ? "its team" : "the team"} first`;

/** What a bulk change of the lead adds to "Assigned 4 matters to Alex Kim": the teams they joined, and the matters left as they were. */
export function leadText(done: string, name: string, { changed, unchanged, joined, refused }: { changed: number; unchanged: number; joined: number; refused: LeftOut }): string {
  // The number said counts the ones they led already, whose teams they didn't join now.
  const said = changed + unchanged;
  const teams = joined === 0 ? [] : [`${name} joined ${joined < said ? `the team on ${joined.toLocaleString("en-US")} of them` : said === 1 ? "its team" : "their teams"}`];
  const left = refused.ids.length ? [`${and(refused)} stayed as ${refused.ids.length === 1 ? "it was" : "they were"}: ${first(name, refused)}`] : [];
  return [done, ...teams, ...left].join(". ");
}

/** When none of them could be: what a refusal says. */
export function noneLedText(name: string, refused: LeftOut): string {
  return `${and(refused)} ${refused.ids.length === 1 ? "wasn't" : "weren't"} assigned: ${first(name, refused)}`;
}
