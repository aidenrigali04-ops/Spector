/** Onboarding sits on the desk, away from the app frame: the wordmark, one column, nothing else to look at (S2). */
export default function OnboardingLayout({ children }: LayoutProps<"/">) {
  return <div className="min-h-dvh bg-desk">{children}</div>;
}
