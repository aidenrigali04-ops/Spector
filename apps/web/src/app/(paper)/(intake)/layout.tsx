/**
 * The public intake form stands alone: no app frame, only the firm's brand. It scrolls inside its own box, as every
 * page does.
 */
export default function IntakeLayout({ children }: LayoutProps<"/">) {
  return <div className="scroll-quiet flex h-dvh flex-col overflow-y-auto bg-white text-[16px] leading-[1.55]">{children}</div>;
}
