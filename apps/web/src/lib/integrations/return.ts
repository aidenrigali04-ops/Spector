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

const LEFT = "spector:integrations:left";

/**
 * Remembers, in this tab only, that the member left for a tool's own consent screen. Some of those screens have no
 * Cancel, so the way out is the browser's Back, which tells Spector nothing.
 */
export function rememberLeft(tool: string): void {
  try {
    sessionStorage.setItem(LEFT, tool);
  } catch {
    // Storage can be off (private windows, policies); coming back is then just the page as it was.
  }
}

/** The tool they left for and came back from. Told once. */
export function takeLeft(): string | null {
  try {
    const tool = sessionStorage.getItem(LEFT);
    sessionStorage.removeItem(LEFT);
    return tool;
  } catch {
    return null;
  }
}
