import { getSessionId, trackBrowsing } from "./activity.functions";

// Instagram's webview can receive an interactive Cloudflare challenge for this
// background POST. Keep history local there. This is never an authorization check.
export async function syncBrowsing(data: {
  path: string;
  entityType?: string;
  entityId?: string;
  metadata: Record<string, string>;
}) {
  if (typeof window === "undefined" || /\bInstagram\b/i.test(window.navigator.userAgent)) return;
  try {
    await trackBrowsing({ data: { ...data, sessionId: getSessionId() || undefined } });
  } catch {
    // Optional analytics must not interrupt navigation or retry a challenged POST.
  }
}
