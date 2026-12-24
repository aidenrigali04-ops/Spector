/**
 * The app's redirects (next.config.ts). One interface (owner, 2026-12-07): the chat screens' duplicate modules
 * and the old settings address lead to the shell's own pages. `/email` goes to `/messages` until Email ships.
 */
export const REDIRECTS = [
  // The workspace's home was at `/` until the landing page took it: a saved link to a client's or matter's chat still opens.
  { source: "/", has: [{ type: "query" as const, key: "client" }], destination: "/dashboard", permanent: false },
  { source: "/", has: [{ type: "query" as const, key: "matter" }], destination: "/dashboard", permanent: false },
  { source: "/documents", destination: "/docs", permanent: false },
  { source: "/invoicing", destination: "/invoices", permanent: false },
  { source: "/email", destination: "/messages", permanent: false },
  { source: "/preferences", destination: "/settings/answers", permanent: false },
  // Two screens that only showed a planned layout, with invented documents marked "Attorney reviewed", stood open to
  // anyone who typed the address. Whoever builds either page for real takes its line out.
  { source: "/templates", destination: "/legal-templates", permanent: false },
  { source: "/agents", destination: "/dashboard", permanent: false },
  // The old New matter page: matters are made from the list's Create matter.
  { source: "/matters/new", destination: "/matters", permanent: false },
  // Settings opens on its first section. A redirect here, not a page: a page calling redirect() under the
  // settings layout failed dev's `instant` check.
  { source: "/settings", destination: "/settings/firm", permanent: false },
];
