"use client";

import { MODULE_SCREENS } from "@/components/modules";
import { Button } from "@/components/ui/button";
import { SquarePen } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { AppFrame } from "./app-frame";
import { ModulePlaceholder } from "./module-placeholder";
import { navItems, NO_FEATURES, type NavFeatures } from "./nav";
import { usePreviewState } from "./preview-state";

/** The frame for a page without a preview: the sidebar, the header with `title`, and the page. */
export function PageFrame({ title, nav = NO_FEATURES, children }: { title: string; nav?: NavFeatures; children: ReactNode }) {
  const preview = usePreviewState();
  return (
    <AppFrame preview={preview} title={title} nav={nav}>
      {children}
    </AppFrame>
  );
}

/** A placement's page: its shown screen when one exists, else the "Not built yet." placeholder. */
export function ModuleFrame({ slug, title, line, nav }: { slug: string; title: string; line: string; nav: NavFeatures }) {
  const Screen = MODULE_SCREENS[slug];
  return <PageFrame title={title} nav={nav}>{Screen ? <Screen /> : <ModulePlaceholder line={line} />}</PageFrame>;
}

/** The "New check" link a message screen offers. */
export function NewCheckLink() {
  return (
    <Button asChild variant="outline" size="lg" className="px-4 text-small">
      <Link href="/">
        <SquarePen aria-hidden />
        New check
      </Link>
    </Button>
  );
}

/**
 * A short message in the frame (not found, something went wrong): the header carries the heading; this
 * is the line, an optional reference, and the way on.
 */
export function MessageScreen({
  title,
  line,
  nav = NO_FEATURES,
  history = false,
  reference,
  actions,
}: {
  title: string;
  line: string;
  nav?: NavFeatures;
  /** Offer a History link too, when History is built and on. */
  history?: boolean;
  reference?: string;
  actions?: ReactNode;
}) {
  const showHistory = history && navItems(nav).some((i) => i.href === "/checks" && i.built);
  return (
    <PageFrame title={title} nav={nav}>
      <div className="flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-4 md:px-6">
        <div className="flex w-full max-w-[760px] flex-col items-start gap-4 py-16">
          <div className="flex flex-col gap-1">
            <p className="text-body">{line}</p>
            {reference ? <p className="text-small text-muted-foreground">Reference: {reference}</p> : null}
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            {actions}
            {showHistory ? (
              <Button asChild variant="outline" size="lg" className="px-4 text-small">
                <Link href="/checks">History</Link>
              </Button>
            ) : null}
            <NewCheckLink />
          </div>
        </div>
      </div>
    </PageFrame>
  );
}
