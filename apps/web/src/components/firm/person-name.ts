// Plain module (no "use client"): the matter page calls this on the server, and the team panel in the browser.

/** A person's name as the team shows it; a member with no profile name is "Unnamed member". */
export function personName(name: string | null | undefined): string {
  return name?.trim() || "Unnamed member";
}
