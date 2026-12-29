/** A matter's record: its tabs, as links name them (/matters/…?tab=discovery). */
export const MATTER_TABS = ["overview", "activities", "events", "records", "discovery", "negotiations"] as const;
export type MatterTab = (typeof MATTER_TABS)[number];

/** The tab an address asks for; Overview for none, or one there isn't. */
export const matterTab = (asked: string | string[] | undefined): MatterTab => MATTER_TABS.find((t) => t === asked) ?? "overview";
