import { Shell } from "@/components/shell/shell";

/** Every signed-in page shares the frame: rail, top bar and preview. */
export default function AppLayout({ children }: LayoutProps<"/">) {
  return <Shell>{children}</Shell>;
}
