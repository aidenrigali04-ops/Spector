/** Where an office is on a map: a search for its address, opened only when someone asks. */
export const mapHref = (o: { street?: string | null; city?: string | null; state?: string | null }) =>
  `https://www.google.com/maps/search/?${new URLSearchParams({ api: "1", query: [o.street, o.city, o.state].filter(Boolean).join(", ") })}`;

/** A phone number as a link a phone can call. An extension is left for the person: "(212) 555-0142 x3" calls the office. */
export const telHref = (phone: string) => `tel:${phone.replace(/x.*$/i, "").replace(/[^\d+]/g, "")}`;
