"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Choice } from "@/server/billing/invoices";
import { Button } from "../ui";
import { StartInvoice } from "./start-invoice";

/** Start an invoice: choose the matter (already chosen when the link came from one), and its draft opens. */
export function NewInvoice({ matters, matterId, wordsFor = null }: { matters: Choice[]; matterId: string | null; wordsFor?: string | null }) {
  const router = useRouter();
  return (
    <div className="mx-auto w-full max-w-[480px] px-4 py-10 md:px-6">
      <div className="flex flex-col gap-4 rounded-lg border border-line bg-card p-5">
        <div>
          <h2 className="text-lg font-semibold text-ink">New invoice</h2>
          <p className="mt-1 text-sm text-muted">
            {matters.length === 0 ? "There are no matters you can bill on." : "An invoice bills one matter. It stays a draft until it is finalized."}
          </p>
        </div>
        <StartInvoice
          matters={matters}
          matterId={matterId}
          wordsFor={wordsFor}
          onStarted={(id) => router.replace("/invoices/" + id + "/edit")}
          cancel={
            <Button asChild variant="ghost">
              <Link href="/invoices">Cancel</Link>
            </Button>
          }
        />
      </div>
    </div>
  );
}
