/** The signing page stands alone: no app frame, nothing of the firm's but the agreement and who sent it. */
export default function SignLayout({ children }: LayoutProps<"/">) {
  return <div className="flex min-h-dvh flex-col bg-desk">{children}</div>;
}
