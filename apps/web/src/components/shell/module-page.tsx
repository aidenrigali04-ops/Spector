import type { Metadata } from "next";
import { navFeatures } from "@/lib/checks-server";
import { SIDEBAR_BOOT_SCRIPT } from "./layout-constants";
import { MODULE_LINES } from "./module-placeholder";
import { PLACEMENTS } from "./nav";
import { ModuleFrame } from "./page-frame";
import { membersOnly } from "./signed-in";

function placementFor(href: string) {
  const item = PLACEMENTS.find((p) => p.href === href);
  if (!item) throw new Error(`No placement for ${href}`);
  return item;
}

export function moduleMetadata(href: string): Metadata {
  return { title: placementFor(href).label };
}

/** A placement's page (server): the frame, with the module's shown screen or its placeholder. */
export function ModulePage({ href }: { href: string }) {
  const item = placementFor(href);
  return (
    <>
      {/* Applies a collapsed sidebar before the first paint, so it never draws open and then shuts. */}
      <script dangerouslySetInnerHTML={{ __html: SIDEBAR_BOOT_SCRIPT }} />
      {membersOnly(<ModuleFrame slug={href.slice(1)} title={item.label} line={MODULE_LINES[href] ?? ""} nav={navFeatures(process.env)} />)}
    </>
  );
}
