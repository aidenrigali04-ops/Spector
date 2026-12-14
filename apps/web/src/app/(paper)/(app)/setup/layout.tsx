/** The guided setup scrolls on its own, like Settings, beside the app's sidebar. */
export default function SetupLayout({ children }: LayoutProps<"/setup">) {
  return <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto">{children}</div>;
}
