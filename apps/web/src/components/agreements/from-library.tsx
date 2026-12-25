"use client";

import { FileText } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { addFromLibrary } from "@/app/(paper)/(app)/agreements/templates/from-library/actions";
import { FIRST_TEMPLATE_KEY, SITE_LINKS } from "../site/links";
import { Button, buttonClass, EmptyState, Skeleton } from "../ui";

/**
 * Brings in the legal template this tab filled in on the site, then opens it in the editor. It's kept in the tab until
 * it has been added, so a reload or a refusal loses nothing; once added it's gone, so it's never added twice.
 */
export function FromLibrary() {
  const router = useRouter();
  const [state, setState] = useState<"adding" | "nothing" | { message: string }>("adding");
  const asked = useRef(false);
  const add = useCallback(async () => {
    let input: unknown = null;
    try {
      input = JSON.parse(sessionStorage.getItem(FIRST_TEMPLATE_KEY) ?? "null");
    } catch {
      // Storage refused, or what's there can't be read: there's nothing to add.
    }
    if (!input) return setState("nothing");
    setState("adding");
    const made = await addFromLibrary(input).catch(() => ({ ok: false as const, message: "Spector couldn’t be reached. Check your connection and try again." }));
    if (!made.ok) return setState({ message: made.message });
    try {
      sessionStorage.removeItem(FIRST_TEMPLATE_KEY);
    } catch {
      // It stays until the tab closes.
    }
    router.replace(`/agreements/templates/${made.id}`);
  }, [router]);
  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    queueMicrotask(() => void add());
  }, [add]);

  return (
    <div className="scroll-quiet min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-[720px] px-4 py-12 md:px-8 md:py-20">
        {state === "adding" ? (
          <div role="status">
            <h1 className="text-xl font-semibold text-ink">Adding it to your templates</h1>
            <p className="mt-1 text-sm text-muted">Your answers and everyone’s signature lines come with it.</p>
            <div aria-hidden="true" className="mt-6 space-y-3 rounded-md border border-line bg-card p-8">
              <Skeleton className="mx-auto h-5 w-1/2" />
              <Skeleton className="mt-6! h-3 w-full" />
              <Skeleton className="h-3 w-11/12" />
              <Skeleton className="h-3 w-2/3" />
            </div>
          </div>
        ) : state === "nothing" ? (
          <EmptyState
            art={<FileText aria-hidden className="size-6 text-icon" />}
            title="There’s no template waiting"
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Link href={SITE_LINKS.templates} className={buttonClass("primary")}>
                  Browse legal templates
                </Link>
                <Link href="/agreements/templates" className={buttonClass("secondary")}>
                  Your firm’s templates
                </Link>
              </div>
            }
          >
            Fill one in from the library, then choose Send it for signature.
          </EmptyState>
        ) : (
          <>
            <h1 className="text-xl font-semibold text-ink">Your template wasn’t added</h1>
            <p role="alert" className="mt-1.5 text-sm text-muted">
              {state.message} What you filled in is kept in this tab.
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              <Button variant="primary" onClick={() => void add()}>
                Try again
              </Button>
              <Link href={SITE_LINKS.templates} className={buttonClass("secondary")}>
                Browse legal templates
              </Link>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
