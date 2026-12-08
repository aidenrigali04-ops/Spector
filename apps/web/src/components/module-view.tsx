"use client";

import { moduleBySlug } from "@/lib/modules";
import { useShell } from "./shell/shell-context";
import { ProductLogo } from "./brand/logos";
import { Button, EmptyState } from "./ui";

/** A workspace page that isn't built yet: it explains what arrives there. Clients and Matters have their own indexes. */
export function ModuleView({ slug }: { slug: string }) {
  const mod = moduleBySlug(slug)!;
  return (
    <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[1040px] px-4 pt-4 pb-12 md:px-8">
        <header className="flex items-center gap-3.5">
          <ProductLogo product={mod.product} size={32} />
          <div className="min-w-0">
            <h1 className="text-xl font-semibold text-ink">{mod.label}</h1>
            <p className="mt-0.5 text-sm text-muted">{mod.blurb}</p>
          </div>
        </header>
        <div className="mt-6">
          <Empty slug={slug} />
        </div>
      </div>
    </div>
  );
}

function Empty({ slug }: { slug: string }) {
  const { startChat } = useShell();
  const mod = moduleBySlug(slug)!;
  return (
    <div className="rounded-lg border border-dashed border-line-ink">
      <EmptyState
        art={<ProductLogo product={mod.product} size={44} />}
        title={`Nothing in ${mod.label} yet`}
        action={
          mod.start ? (
            <Button variant="primary" onClick={() => startChat(mod.start!.prompt)}>
              {mod.start.label}
            </Button>
          ) : null
        }
      >
        {mod.label} is on its way. You can start the work in chat now, and it will be filed here when {mod.label} opens.
      </EmptyState>
    </div>
  );
}
