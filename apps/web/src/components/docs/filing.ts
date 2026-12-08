/** Where a document is filed: always a client, and one of its matters when it's for one. */
export interface DocFiling {
  client: { id: string; name: string };
  matter: { id: string; number: string; title: string } | null;
}

/** What a filing reads as, in lists, toasts and chips: "<number> · <name>", or the client's name. */
export const filingLabel = (f: DocFiling) =>
  f.matter ? `${f.matter.number} · ${f.matter.title}` : f.client.name;
