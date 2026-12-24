/** Signing in sits away from the app frame. Each page draws its own split screen (AuthPage), since the picture differs. */
export default function AuthLayout({ children }: LayoutProps<"/">) {
  return children;
}
