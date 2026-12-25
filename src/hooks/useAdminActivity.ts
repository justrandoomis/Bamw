import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";

const key = ["admin-availability"] as const;
const interval = 30_000;

// A trailing report covers the last interaction. An idle, visible tab never
// renews presence on its own, even when its queries refresh in the background.
export function watchAdminActivity(report: () => void) {
  let last = -Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function cancel() {
    clearTimeout(timer);
    timer = undefined;
  }
  function send() {
    cancel();
    if (document.visibilityState !== "visible") return;
    last = Date.now();
    report();
  }
  function active() {
    if (document.visibilityState !== "visible") return;
    const delay = interval - (Date.now() - last);
    if (delay <= 0 || delay > interval) send();
    else timer ??= setTimeout(send, delay);
  }
  function resume() {
    if (document.visibilityState !== "visible") cancel();
    else if (Date.now() - last > 1000) send();
  }
  const inputs = ["pointerdown", "keydown", "wheel", "touchstart"];
  for (const input of inputs)
    window.addEventListener(input, active, { passive: true, capture: true });
  document.addEventListener("visibilitychange", resume);
  window.addEventListener("pageshow", resume);
  window.addEventListener("pagehide", cancel);
  send();
  return () => {
    cancel();
    for (const input of inputs) window.removeEventListener(input, active, true);
    document.removeEventListener("visibilitychange", resume);
    window.removeEventListener("pageshow", resume);
    window.removeEventListener("pagehide", cancel);
  };
}

export function useAdminActivity(isAdmin: boolean) {
  const client = useQueryClient();
  const { data } = useQuery({
    queryKey: key,
    queryFn: api.getAdminAvailability,
    enabled: isAdmin,
    staleTime: 15_000,
    refetchInterval: 60_000,
  });
  const enabled = isAdmin && data?.config?.mode === "activity";
  useEffect(() => {
    if (!enabled) return;
    return watchAdminActivity(() => {
      void api
        .recordAdminActivity()
        .then(() => {
          const current = client.getQueryData<typeof data>(key);
          if (current?.config?.mode === "activity" && !current.availability.isAvailable) {
            void client.invalidateQueries({ queryKey: key });
          }
        })
        .catch(() => {
          // A failed report expires naturally. Retry on the next activity.
        });
    });
  }, [client, enabled]);
}
