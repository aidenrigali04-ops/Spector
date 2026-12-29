/**
 * The payment page stands alone, as the signing page does: no app frame, nothing of the firm's but the invoice and
 * who sent it. It scrolls inside its own box, which takes the keyboard's focus: a page with nothing left to press still
 * has to scroll.
 */
export default function PayLayout({ children }: LayoutProps<"/">) {
  return (
    <div
      role="group"
      aria-label="Payment page"
      tabIndex={0}
      className="scroll-quiet flex h-dvh flex-col overflow-y-auto bg-desk outline-hidden focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-cta print:h-auto print:overflow-visible"
    >
      {children}
    </div>
  );
}
