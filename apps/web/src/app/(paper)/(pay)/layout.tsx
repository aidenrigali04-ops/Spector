/**
 * The payment page stands alone, as the signing page does: no app frame, nothing of the firm's but the invoice and
 * who sent it. It scrolls inside its own box.
 */
export default function PayLayout({ children }: LayoutProps<"/">) {
  return <div className="scroll-quiet flex h-dvh flex-col overflow-y-auto bg-desk print:h-auto print:overflow-visible">{children}</div>;
}
