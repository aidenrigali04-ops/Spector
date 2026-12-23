import { redirect } from "next/navigation";
import { SITE_LINKS } from "@/components/site/links";

/** The kinds of lawyer are chosen on the directory itself. */
export default function Page() {
  redirect(SITE_LINKS.directory);
}
