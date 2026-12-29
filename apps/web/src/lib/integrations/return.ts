/** How connecting a tool ended, as the page the member comes back to is told: `?integration=hubspot&result=connected`. */
export const RESULTS = ["connected", "cancelled", "failed"] as const;
export type ConnectResult = (typeof RESULTS)[number];

export function returnPath(home: string, tool: string | null, result: ConnectResult): string {
  return `${home}?${new URLSearchParams({ integration: tool ?? "all", result })}`;
}

/** Where a tool's page in Integrations opens, for a link to it. */
export const toolPath = (home: string, tool: string): string => `${home}?${new URLSearchParams({ integration: tool })}`;

/**
 * What a page's address says about a tool, and the address without it: a connection just tried and how it ended, or, with no
 * result, a link to the tool's page. Null when it says nothing.
 */
export function readReturn(href: string): { tool: string; result: ConnectResult | null; rest: string } | null {
  const url = new URL(href);
  const tool = url.searchParams.get("integration");
  const said = url.searchParams.get("result");
  const result = RESULTS.find((r) => r === said) ?? null;
  if (!tool || (said !== null && !result)) return null;
  url.searchParams.delete("integration");
  url.searchParams.delete("result");
  return { tool, result, rest: `${url.pathname}${url.search}${url.hash}` };
}

const OPEN = "spector:integrations:open";

/** Opens a tool's page over the page they're on, where there's a chat box to open it from. False when there isn't. */
export const openHere = (tool: string): boolean => !window.dispatchEvent(new CustomEvent(OPEN, { detail: tool, cancelable: true }));

/** The chat box's side of it. Returns what stops listening. */
export function onOpenHere(open: (tool: string) => void): () => void {
  const asked = (e: Event) => {
    // One chat box answers, where a page has two.
    if (e.defaultPrevented) return;
    e.preventDefault();
    open((e as CustomEvent<string>).detail);
  };
  window.addEventListener(OPEN, asked);
  return () => window.removeEventListener(OPEN, asked);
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
