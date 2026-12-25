import type { Metadata } from "next";
import { NotFoundPage } from "@/components/site/not-found-page";
import { NO_PAGE } from "@/components/site/site-pages";
import RootLayout from "./(paper)/layout";

export const metadata: Metadata = NO_PAGE;

/** Any address that matches no page at all. Next draws it without the layouts, so it brings the root one itself. */
export default function GlobalNotFound() {
  return (
    <RootLayout params={Promise.resolve({})}>
      <NotFoundPage />
    </RootLayout>
  );
}
