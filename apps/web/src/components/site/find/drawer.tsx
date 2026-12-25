import { SITUATIONS } from "@spector/core";
import { clsx } from "clsx";
import Link from "next/link";
import type { ReactNode } from "react";
import { findPath, practiceName, type FindArea, type FindState } from "./areas";
import "./drawer.css";

/** What a folder's tab has room for, where the directory's own words run longer. */
const ON_TAB: Partial<Record<FindArea["id"], string>> = { employment: "Fired, underpaid or mistreated", intellectual_property: "A name, a work or an invention" };

/**
 * Kinds of lawyer as the tabs of a full drawer, each a link to its find page (in a state, that state's). What's on the
 * drawer's front is the button for someone who wants none of them. `brief` leaves only the names.
 */
export function Drawer({ label, areas, state, brief = false, children }: { label: string; areas: readonly FindArea[]; state?: FindState; brief?: boolean; children: ReactNode }) {
  return (
    <nav aria-label={label} className={clsx("drawer", brief && "drawer-brief")}>
      <ul>
        {areas.map((a) => (
          <li key={a.id}>
            <Link href={findPath(a, state)}>
              <b>{practiceName(a)}</b>
              {brief ? null : <span>{ON_TAB[a.id] ?? SITUATIONS.find((s) => s.area === a.id)?.says}</span>}
            </Link>
          </li>
        ))}
      </ul>
      <p className="drawer-front">{children}</p>
    </nav>
  );
}
