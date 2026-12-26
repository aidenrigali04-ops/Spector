"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { forgetMessages } from "@/components/messages/kept";
import { Button } from "@/components/ui";
import { forgetTab } from "@/lib/use-persistent-state";

export function SignOutButton() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  return (
    <Button
      variant="secondary"
      loading={pending}
      onClick={() => {
        setPending(true);
        forgetTab();
        forgetMessages();
        void fetch("/auth/sign-out", { method: "POST" }).finally(() => {
          router.replace("/sign-in");
          router.refresh();
        });
      }}
    >
      Sign out
    </Button>
  );
}
