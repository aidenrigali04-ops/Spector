import type { Metadata } from "next";
import { NotFoundPage } from "@/components/site/not-found-page";
import { NO_PAGE } from "@/components/site/site-pages";

export const metadata: Metadata = NO_PAGE;

/**
 * A page outside the app that isn't there. Next puts this in every page's data, so it must never draw anything that
 * needs the request: the app's frame here once made every public page wait for a server. The app has its own.
 */
export default function NotFound() {
  return <NotFoundPage />;
}
