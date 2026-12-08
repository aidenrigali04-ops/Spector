"use client";

import { createContext, use } from "react";
import type { Viewer } from "@/server/viewer";

const ViewerContext = createContext<Promise<Viewer | null> | null>(null);

/**
 * Hands the signed-in person to client components without making the frame wait for them. Null for a
 * visitor: home, checks and the shown modules are open (owner, 2026-12-06: the dashboard is free).
 */
export function ViewerProvider({
  viewer,
  children,
}: {
  viewer: Promise<Viewer | null>;
  children: React.ReactNode;
}) {
  return <ViewerContext value={viewer}>{children}</ViewerContext>;
}

/** The signed-in person, or null for a visitor (or with no provider). Suspends until known, so call it inside a <Suspense>. */
export function useViewerOrNull(): Viewer | null {
  const viewer = use(ViewerContext);
  return viewer ? use(viewer) : null;
}

/** The signed-in person and their firm, on a members' page (its server page has already sent a visitor to sign in). */
export function useViewer(): Viewer {
  const viewer = useViewerOrNull();
  if (!viewer) throw new Error("useViewer is for a signed-in member's page");
  return viewer;
}
