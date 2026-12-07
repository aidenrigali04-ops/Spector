import { SpectorWordmark } from "@/components/brand/logos";

/** Signing in sits on the desk, away from the app frame: one card, nothing else to look at. */
export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-dvh flex-col items-center bg-desk px-4 pt-[min(18vh,9rem)] pb-10">
      <SpectorWordmark size={26} className="mb-8" />
      <main className="w-full max-w-[25rem]">{children}</main>
    </div>
  );
}
