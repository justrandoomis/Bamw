/**
 * Which messages the member gets, and how, for real.
 *
 * This screen was a mock: four toggles over local component state, a fake
 * half-second spinner, and a comment reading "In a real app, fetch actual
 * notification settings here". It then became the real Telegram-only screen;
 * now it is the same panel the account settings show — browser, email and
 * Telegram next to the categories — so the Mini App and the site cannot say
 * two different things about one member.
 */
import { createFileRoute } from "@tanstack/react-router";

import { NotificationSettingsPanel } from "@/components/notifications/NotificationSettingsPanel";
import { TelegramLayout } from "@/components/telegram/TelegramLayout";

export const Route = createFileRoute("/telegram/notifications")({
  component: NotificationsCenter,
});

function NotificationsCenter() {
  return (
    <TelegramLayout title="الإشعارات">
      <div className="rounded-[24px] border border-line-2 bg-surface-2 p-4 shadow-sm">
        <NotificationSettingsPanel />
      </div>
    </TelegramLayout>
  );
}
