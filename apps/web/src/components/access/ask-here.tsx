"use client";

import { usePathname } from "next/navigation";
import { AskForAccess } from "./access-ui";

const MATTER = /^\/matters\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:\/|$)/i;

/** "Ask for access" for the matter in the address, on its not-found page (which gets no params). */
export function AskForAccessHere() {
  const id = MATTER.exec(usePathname() ?? "")?.[1];
  return id ? <AskForAccess matterId={id} /> : null;
}
