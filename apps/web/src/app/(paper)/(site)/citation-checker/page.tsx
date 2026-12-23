import { CitesPage } from "@/components/site/cites/cites-page";
import { sitePageMetadata } from "@/components/site/site-pages";

export const ensureStatic = "navigation";

export const metadata = sitePageMetadata("citations");

/** Is that case real? The volume, the page and whose case is printed there, for one citation or a whole brief (S21). */
export default function Page() {
  return <CitesPage />;
}
