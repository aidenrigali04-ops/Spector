"use client";

import { MODULE_SCREENS } from "@/components/modules";
import { ModulePlaceholder } from "./module-placeholder";
import type { NavFeatures } from "./nav";
import { PageFrame } from "./page-frame";

/*
 * Apart from page-frame.tsx so the shown screens (and their sample data) load only on their own pages:
 * page-frame is in every page's first load through the error and not-found screens.
 */

/** A placement's page: its shown screen when one exists, else the "Not built yet." placeholder. */
export function ModuleFrame({
  slug,
  title,
  line,
  nav,
}: {
  slug: string;
  title: string;
  line: string;
  nav: NavFeatures;
}) {
  const Screen = MODULE_SCREENS[slug];
  return (
    <PageFrame title={title} nav={nav}>
      {Screen ? <Screen /> : <ModulePlaceholder line={line} />}
    </PageFrame>
  );
}
