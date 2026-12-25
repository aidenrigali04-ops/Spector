import type { Demo } from "../types";
import { docsFor } from "./docs";
import { clientsFor, mattersFor } from "./people";
import { agreementsFor, channelsFor, eventsFor, invoicesFor, meetingsFor, timeFor, TRUST } from "./work";

/** Raise it when the sample's shape changes: a tab holding an older one starts fresh. */
export const DEMO_VERSION = 2;

/** The whole sample firm, dated from `today` so its week is always the visitor's week. */
export function buildDemo(today: string): Demo {
  return {
    version: DEMO_VERSION,
    today,
    clients: clientsFor(today),
    matters: mattersFor(today),
    docs: docsFor(today),
    agreements: agreementsFor(today),
    invoices: invoicesFor(today),
    events: eventsFor(today),
    time: timeFor(today),
    meetings: meetingsFor(today),
    channels: channelsFor(today),
    chats: [],
    trust: { ...TRUST },
  };
}
