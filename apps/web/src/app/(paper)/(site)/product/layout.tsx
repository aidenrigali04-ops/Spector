export const ensureStatic = "navigation";

/** Every product page is the same for everyone who opens it, so each is built once ((site)/layout.tsx says why). */
export default function Layout({ children }: LayoutProps<"/product">) {
  return children;
}
