/**
 * A firm's client portal stands alone: no app frame, only the firm's brand. It scrolls inside its own box, as every
 * page does.
 */
export default function PortalLayout({ children }: LayoutProps<"/">) {
  return <div className="scroll-quiet flex h-dvh flex-col overflow-y-auto bg-[#f6f7f9]">{children}</div>;
}
