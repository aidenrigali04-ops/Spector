"use client";

import { createContext, use } from "react";
import type { Viewer } from "@/server/viewer";

const ViewerContext = createContext<Promise<Viewer> | null>(null);

/** Hands the signed-in person to client components without making the frame wait for them. */
export function ViewerProvider({ viewer, children }: { viewer: Promise<Viewer>; children: React.ReactNode }) {
  return <ViewerContext value={viewer}>{children}</ViewerContext>;
}

/** The signed-in person and their firm. Suspends until known, so call it inside a <Suspense>. */
export function useViewer(): Viewer {
  const viewer = use(ViewerContext);
  if (!viewer) throw new Error("useViewer needs a ViewerProvider above it");
  return use(viewer);
}
