/**
 * Whether a request comes from a phone, so a page can draw a phone's layout from the first paint: the browser's own
 * word when it gives one (Sec-CH-UA-Mobile), else its user agent. A tablet isn't a phone: it has a computer's room.
 */
export function isPhone(headers: Pick<Headers, "get">): boolean {
  const hint = headers.get("sec-ch-ua-mobile");
  if (hint) return hint.trim() === "?1";
  const agent = headers.get("user-agent") ?? "";
  return /Mobi/.test(agent) && !/iPad/.test(agent);
}
