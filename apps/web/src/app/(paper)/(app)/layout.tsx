import { AppShell } from "@/components/shell/app-shell";

/**
 * Entering the signed-in area from outside it, from sign-in say, may wait for the session: the
 * frame is per person. Moves between pages inside it are still checked for instant navigation.
 */
export const instant = false;

/**
 * Every page shares the frame: rail, top bar and preview. The signed-in person (or none, for a visitor on an
 * open page) loads alongside the page rather than ahead of it; the parts that show them wait in their own
 * boundaries.
 */
export default function AppLayout({ children }: LayoutProps<"/">) {
  return <AppShell>{children}</AppShell>;
}
