"use client";

import { Link2, Menu, PanelRight, PanelRightClose, Share } from "lucide-react";
import { Popover } from "radix-ui";
import { Suspense } from "react";
import { clientById, matterById, ME } from "@/lib/sample-data";
import { CrmNavHere } from "../crm/crm-nav";
import { Avatar, Button, IconButton, Monogram, floating } from "../ui";
import { useShell } from "./shell-context";
import { TOP_BAR_ACTIONS, TOP_BAR_CRUMBS } from "./top-bar-crumbs";

/**
 * Only what applies to the whole page. Left: in a chat, the client (one click from its record) and
 * the chat's title; a record, the way back to its list (TopBarCrumbs); the Clients pages, their
 * switcher; other pages carry their own heading. Right: sharing and the preview toggle.
 */
export function TopBar({ onOpenMenu }: { onOpenMenu: () => void }) {
  const { chat, preview, togglePreview, previewAvailable, openRecord } = useShell();
  const client = clientById(chat?.clientId);

  return (
    <header className="flex h-[var(--topbar-h)] shrink-0 items-center gap-2 px-2 md:px-4">
      <IconButton label="Open menu" className="md:hidden" onClick={onOpenMenu}>
        <Menu />
      </IconButton>

      <Suspense fallback={null}>
        <CrmNavHere />
      </Suspense>

      <nav aria-label="Breadcrumb" className="min-w-0 flex-1">
        <ol id={TOP_BAR_CRUMBS} className="flex min-w-0 items-center gap-1.5 text-sm">
          {chat && client ? (
            <>
              <li className="min-w-0 shrink">
                <button
                  type="button"
                  onClick={() => openRecord({ kind: "client", id: client.id, label: client.name })}
                  className="flex h-7 max-w-full items-center gap-1.5 rounded-sm px-1.5 text-ink-2 hover:bg-surface hover:text-ink"
                  title={`Open ${client.name}`}
                >
                  <Monogram letter={client.name[0]!} className="size-[18px]" />
                  <span className="truncate">{client.name}</span>
                </button>
              </li>
              <li aria-hidden className="text-muted">
                /
              </li>
              <li aria-current="page" className="truncate font-medium text-ink">
                {chat.title}
              </li>
            </>
          ) : null}
        </ol>
      </nav>

      <div id={TOP_BAR_ACTIONS} className="flex shrink-0 items-center gap-1">
        {chat ? <ShareButton /> : null}
        {previewAvailable ? (
          <IconButton
            label={preview.open ? "Close preview" : "Open preview"}
            shortcut="⌘."
            aria-pressed={preview.open}
            onClick={togglePreview}
          >
            {preview.open ? <PanelRightClose /> : <PanelRight />}
          </IconButton>
        ) : null}
      </div>
    </header>
  );
}

/** Sharing stays inside the firm and follows matter access, so the popover says who can open it. */
function ShareButton() {
  const { chat, notify } = useShell();
  const matter = matterById(chat?.matterId);
  const client = clientById(chat?.clientId);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      notify(`Link copied. Only people on the ${matter?.title ?? "matter"} team can open it.`);
    } catch {
      notify("Couldn't copy the link. Copy it from the address bar instead.");
    }
  };

  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <Button variant="ghost" size="sm">
          <Share aria-hidden />
          Share
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={6}
          collisionPadding={12}
          className={`${floating} w-80 p-3`}
        >
          <p className="font-medium">Share this chat</p>
          <p className="mt-1 text-sm text-muted">
            People on the {matter?.title ?? "matter"} team can open it. Anyone screened from{" "}
            {client?.short ?? "this client"} can&apos;t, even with the link.
          </p>
          <ul className="mt-3 flex flex-col gap-2">
            <li className="flex items-center gap-2.5">
              <Avatar initials={ME.initials} className="size-6" />
              <span className="flex-1">{ME.name}</span>
              <span className="text-xs text-muted">Owner</span>
            </li>
            <li className="flex items-center gap-2.5">
              <Avatar initials="MO" className="size-6" />
              <span className="flex-1">Marcus Ortiz</span>
              <span className="text-xs text-muted">Matter team</span>
            </li>
          </ul>
          <div className="mt-3 flex justify-end">
            <Button variant="secondary" size="sm" onClick={copy}>
              <Link2 aria-hidden />
              Copy link
            </Button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
