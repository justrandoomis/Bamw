/**
 * Browser notifications, from the member's side: can this device have them,
 * are they on, and turning them on or off.
 *
 * Imported only by the lazily loaded settings panel and chat card, so none of
 * it is in the first page a shopper downloads.
 *
 * ## The permission prompt
 *
 * `Notification.requestPermission()` is called first thing in the tap's own
 * handler, before any other `await`: Safari, and Chrome's quieter-prompt
 * heuristics, only honour a prompt that comes straight from a gesture, and a
 * prompt shown on page load is the one browsers learn to auto-block.
 */
import { api } from "@/lib/api";

export type PushSupport = "supported" | "unsupported" | "ios-install";

export interface PushEnvironment {
  userAgent: string;
  maxTouchPoints: number;
  hasServiceWorker: boolean;
  hasPushManager: boolean;
  hasNotification: boolean;
  standalone: boolean;
  telegramMiniApp: boolean;
}

/** Inside Telegram's Mini App webview, where Web Push does not exist. */
export function isTelegramMiniApp(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean(
    (window as { Telegram?: { WebApp?: { initData?: string } } }).Telegram?.WebApp?.initData,
  );
}

export function readPushEnvironment(): PushEnvironment {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return {
      userAgent: "",
      maxTouchPoints: 0,
      hasServiceWorker: false,
      hasPushManager: false,
      hasNotification: false,
      standalone: false,
      telegramMiniApp: false,
    };
  }
  return {
    userAgent: navigator.userAgent,
    maxTouchPoints: navigator.maxTouchPoints ?? 0,
    hasServiceWorker: "serviceWorker" in navigator,
    hasPushManager: "PushManager" in window,
    hasNotification: "Notification" in window,
    standalone:
      (navigator as { standalone?: boolean }).standalone === true ||
      (typeof window.matchMedia === "function" &&
        window.matchMedia("(display-mode: standalone)").matches),
    telegramMiniApp: isTelegramMiniApp(),
  };
}

/**
 * Whether this device can have browser notifications at all.
 *
 * iPhone and iPad allow Web Push only to a site added to the home screen
 * (iOS 16.4+); in a Safari tab the API is simply absent. Such a device gets
 * `ios-install` — a hint to add the site to the home screen — instead of a
 * button that could never work. An iPad asks for the desktop site and reports
 * itself as a Mac, so a touch screen on "Macintosh" counts as iOS.
 */
export function detectPushSupport(env: PushEnvironment = readPushEnvironment()): PushSupport {
  if (env.telegramMiniApp) return "unsupported";
  const ios =
    /iPhone|iPad|iPod/.test(env.userAgent) ||
    (/Macintosh/.test(env.userAgent) && env.maxTouchPoints > 1);
  if (ios && !env.standalone) return "ios-install";
  if (!env.hasServiceWorker || !env.hasPushManager || !env.hasNotification) return "unsupported";
  return "supported";
}

export function notificationPermission(): NotificationPermission | "unsupported" {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
  return Notification.permission;
}

function keyBytes(base64url: string): Uint8Array {
  const clean = base64url.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(clean + "=".repeat((4 - (clean.length % 4)) % 4));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

/**
 * The service worker that receives pushes.
 *
 * Registered by the root on production hosts already; registering the same
 * script again is a no-op there, and on a preview host it lets the feature be
 * tried at all.
 */
async function registration(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration("/");
  if (existing) return existing;
  await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  return navigator.serviceWorker.ready;
}

export async function currentPushSubscription(): Promise<PushSubscription | null> {
  if (detectPushSupport() !== "supported") return null;
  try {
    const reg = await navigator.serviceWorker.getRegistration("/");
    return (await reg?.pushManager.getSubscription()) ?? null;
  } catch {
    return null;
  }
}

export type EnableResult = "on" | "denied" | "dismissed" | "failed";

/**
 * Turn browser notifications on for this device. Call it straight from a tap.
 */
export async function enableBrowserPush(publicKey: string): Promise<EnableResult> {
  if (detectPushSupport() !== "supported") return "failed";
  let permission: NotificationPermission;
  try {
    permission = await Notification.requestPermission();
  } catch {
    return "failed";
  }
  if (permission === "denied") return "denied";
  if (permission !== "granted") return "dismissed";
  try {
    const reg = await registration();
    const existing = await reg.pushManager.getSubscription();
    const subscription =
      existing ??
      (await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: keyBytes(publicKey) as unknown as BufferSource,
      }));
    await api.fetch("/api/notifications", {
      method: "POST",
      body: JSON.stringify({ action: "subscribe", subscription: subscription.toJSON() }),
    });
    return "on";
  } catch {
    return "failed";
  }
}

/** Turn them off for this device: the browser's subscription and the shop's copy. */
export async function disableBrowserPush(): Promise<void> {
  const subscription = await currentPushSubscription();
  if (!subscription) return;
  const endpoint = subscription.endpoint;
  try {
    await subscription.unsubscribe();
  } catch {
    /* The server copy is removed below either way. */
  }
  await api
    .fetch("/api/notifications", {
      method: "POST",
      body: JSON.stringify({ action: "unsubscribe", endpoint }),
    })
    .catch(() => undefined);
}

/**
 * Whether this device is on, as far as both the browser and the shop know.
 *
 * A subscription the browser still has but the shop dropped — a push service
 * answered 410 once, say — is quietly sent again when permission is already
 * granted, so "on" on the screen means pushes actually arrive.
 */
export async function browserPushActive(): Promise<boolean> {
  const subscription = await currentPushSubscription();
  if (!subscription || notificationPermission() !== "granted") return false;
  try {
    const answer = await api.fetch<{ subscribed?: boolean }>("/api/notifications", {
      method: "POST",
      body: JSON.stringify({ action: "status", endpoint: subscription.endpoint }),
    });
    if (answer.subscribed) return true;
    await api.fetch("/api/notifications", {
      method: "POST",
      body: JSON.stringify({ action: "subscribe", subscription: subscription.toJSON() }),
    });
    return true;
  } catch {
    return false;
  }
}

/** What `/api/notifications` answers. */
export interface NotificationStatus {
  reach?: import("./member-reach.server").MemberReach;
  push: { enabled: boolean; publicKey: string | null; devices: number };
  email: { configured: boolean; enabled: boolean; address: string | null };
  preferences: { orders: boolean; messages: boolean; promotions: boolean };
  channels: { browser: boolean; email: boolean; telegram: boolean };
}

export const NOTIFICATION_STATUS_KEY = ["notification-status"] as const;

export function fetchNotificationStatus(): Promise<NotificationStatus> {
  return api.fetch<NotificationStatus>("/api/notifications");
}
