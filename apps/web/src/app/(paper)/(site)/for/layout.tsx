export const ensureStatic = "navigation";

/** Every practice page is the same for everyone who opens it, so each is built once ((site)/layout.tsx says why). */
export default function Layout({ children }: LayoutProps<"/for">) {
  return children;
}
