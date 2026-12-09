import { Suspense } from "react";
import { SettingsNav, SettingsNavList, SettingsScrollReset } from "./settings-nav";

/** Settings: a short list of sections on the left, the section on the right. */
export default function SettingsLayout({ children }: LayoutProps<"/settings">) {
  return (
    <div id="settings-scroll" className="scroll-quiet min-h-0 flex-1 overflow-y-auto">
      <Suspense fallback={null}>
        <SettingsScrollReset />
      </Suspense>
      <div className="mx-auto flex w-full max-w-[1120px] gap-10 px-4 pt-6 pb-16 max-md:flex-col max-md:gap-5 md:px-8">
        <aside className="w-44 shrink-0 max-md:w-full">
          <p className="px-2 text-xs font-medium text-muted">Settings</p>
          <Suspense fallback={<SettingsNavList pathname={null} />}>
            <SettingsNav />
          </Suspense>
        </aside>
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </div>
  );
}
