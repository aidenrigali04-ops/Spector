import { Greeting } from "@/components/greeting";
import { LeftRail } from "@/components/left-rail";
import { PromptBar } from "@/components/prompt-bar";
import { TopBar } from "@/components/top-bar";

export default function Home() {
  return (
    <div className="flex min-h-dvh">
      <LeftRail />
      <main className="flex flex-1 flex-col">
        <TopBar />
        <section className="flex flex-1 flex-col items-center justify-center gap-8 px-4 pb-24">
          <div className="flex flex-col items-center gap-2">
            <Greeting />
            <p className="text-center text-muted">The AI that checks the AI — and teaches you to think like a lawyer.</p>
          </div>
          <PromptBar />
        </section>
      </main>
    </div>
  );
}
