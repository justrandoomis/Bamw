import { api } from "./api";

type VerificationStatus = Awaited<ReturnType<typeof api.telegramLinkStatus>>["status"];

/**
 * The browser and the Mini App can be watching the same 15-minute session.
 * Leave room in the status endpoint's shared limit, and never overlap requests.
 */
export function watchTelegramVerification(
  reference: string,
  onStatus: (status: VerificationStatus) => void,
) {
  let active = true;
  let attempts = 0;
  let timer = setTimeout(poll, 1500);

  async function poll() {
    try {
      const { status } = await api.telegramLinkStatus(reference);
      if (!active) return;
      onStatus(status);
      if (status !== "pending" && status !== "contact_required") return;
    } catch {
      // An intermittent network failure shouldn't interrupt the contact prompt.
    }
    if (!active) return;
    attempts += 1;
    timer = setTimeout(poll, attempts < 5 ? 2500 : attempts < 10 ? 6000 : 20000);
  }

  return () => {
    active = false;
    clearTimeout(timer);
  };
}
