import { KeepsEarly } from "@/components/shell/keeps-early";

/** Onboarding sits away from the app frame (S2): the questions, and the page they fill in beside them. */
export default function OnboardingLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="min-h-dvh bg-paper">
      <KeepsEarly>{children}</KeepsEarly>
    </div>
  );
}
