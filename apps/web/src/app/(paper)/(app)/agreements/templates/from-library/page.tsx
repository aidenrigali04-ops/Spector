import type { Metadata } from "next";
import { FromLibrary } from "@/components/agreements/from-library";

export const metadata: Metadata = { title: "Adding a template · Agreements" };

/** Where someone lands who filled in a legal template on the site and signed up to send it (S18). */
export default function FromLibraryPage() {
  return <FromLibrary />;
}
