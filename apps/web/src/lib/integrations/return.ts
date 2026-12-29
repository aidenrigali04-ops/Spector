/** How connecting a tool ended, as the page the member comes back to is told: `?integration=hubspot&result=connected`. */
export const RESULTS = ["connected", "cancelled", "failed"] as const;
export type ConnectResult = (typeof RESULTS)[number];

export function returnPath(home: string, tool: string | null, result: ConnectResult): string {
  return `${home}?${new URLSearchParams({ integration: tool ?? "all", result })}`;
}

/** What a page's address says about a connection just tried, and the address without it. Null when it says nothing. */
export function readReturn(href: string): { tool: string; result: ConnectResult; rest: string } | null {
  const url = new URL(href);
  const tool = url.searchParams.get("integration");
  const result = RESULTS.find((r) => r === url.searchParams.get("result"));
  if (!tool || !result) return null;
  url.searchParams.delete("integration");
  url.searchParams.delete("result");
  return { tool, result, rest: `${url.pathname}${url.search}${url.hash}` };
}
