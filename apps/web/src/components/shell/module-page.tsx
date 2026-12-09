import type { Metadata } from "next";
import { navFeatures } from "@/lib/checks-server";
import { MODULE_LINES } from "./module-placeholder";
import { ModuleFrame } from "./module-frame";
import { withMember } from "./signed-in";

/** The modules shown as a preview screen until their phase builds them, by address. */
const MODULE_TITLES: Record<string, string> = {
  "/templates": "Templates",
  "/agents": "Agents",
  "/review-tables": "Review tables",
};

function placementFor(href: string) {
  const label = MODULE_TITLES[href];
  if (!label) throw new Error(`No placement for ${href}`);
  return { label };
}

export function moduleMetadata(href: string): Metadata {
  return { title: placementFor(href).label };
}

/** A placement's page (server): the frame, with the module's shown screen or its placeholder. */
export function ModulePage({ href }: { href: string }) {
  const item = placementFor(href);
  return (
    <>
      {withMember(
        <ModuleFrame
          slug={href.slice(1)}
          title={item.label}
          line={MODULE_LINES[href] ?? ""}
          nav={navFeatures(process.env)}
        />,
      )}
    </>
  );
}
