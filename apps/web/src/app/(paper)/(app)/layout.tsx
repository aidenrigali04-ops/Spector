import { Shell } from "@/components/shell/shell";
import { ViewerProvider } from "@/components/viewer";
import { getViewer } from "@/server/viewer";

/**
 * Entering the signed-in area from outside it, from sign-in say, may wait for the session: the
 * frame is per person. Moves between pages inside it are still checked for instant navigation.
 */
export const instant = false;

/**
 * Every signed-in page shares the frame: rail, top bar and preview. The signed-in person loads
 * alongside the page rather than ahead of it; the parts that show them wait in their own boundaries.
 */
export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <ViewerProvider viewer={getViewer()}>
      <Shell>{children}</Shell>
    </ViewerProvider>
  );
}
