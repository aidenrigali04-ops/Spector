import type { Metadata } from "next";
import { Suspense } from "react";
import { Skeleton } from "@/components/ui";
import { notificationPreferences } from "@/server/notifications";
import { SettingsHeader } from "../settings-ui";
import { NotificationSettings } from "./notification-settings";

export const metadata: Metadata = { title: "Notifications" };

export default function NotificationsSettingsPage() {
  return (
    <>
      <SettingsHeader title="Notifications">What the rail tells you about. These are yours alone; no one else at the firm sees them.</SettingsHeader>
      <Suspense fallback={<Skeleton className="h-56 w-full rounded-lg" />}>
        <Preferences />
      </Suspense>
    </>
  );
}

async function Preferences() {
  return <NotificationSettings initial={await notificationPreferences()} />;
}
