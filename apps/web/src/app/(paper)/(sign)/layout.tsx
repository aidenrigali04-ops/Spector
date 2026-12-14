/**
 * The signing page stands alone: no app frame, nothing of the firm's but the agreement and who sent it. It scrolls
 * inside its own box, as every page does, so moving to a field moves this box and never the document under it.
 */
export default function SignLayout({ children }: LayoutProps<"/">) {
  return <div className="scroll-quiet flex h-dvh flex-col overflow-y-auto bg-desk print:h-auto print:overflow-visible">{children}</div>;
}
