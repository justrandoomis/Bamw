/**
 * One tap to Telegram and back, for every screen that offers it: the prompt
 * and the settings panel.
 *
 * The bot's link is fetched while the member reads, so the button can open it
 * inside the same tap — a window opened after a network wait is a popup Safari
 * drops. The link is single-use and good for fifteen minutes; one about to
 * lapse is fetched again. While the member is away in Telegram the screen
 * keeps asking whether it took, and says so by itself when they return.
 */
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";

import { api } from "@/lib/api";
import { telegramLinkUsable, telegramReachesMember } from "@/lib/telegramNudge";

export const TELEGRAM_STATUS_KEY = ["telegram-link"] as const;
const WAIT_FOR_LINK_MS = 16 * 60_000;

/** The bot, from the shop in a browser or from inside Telegram's own Mini App. */
function openTelegram(url: string): void {
  const webApp = window.Telegram?.WebApp;
  if (webApp?.initData && webApp.openTelegramLink) webApp.openTelegramLink(url);
  else window.open(url, "_blank", "noopener");
}

export function useTelegramConnect(enabled: boolean) {
  const [waiting, setWaiting] = useState(false);
  const [failed, setFailed] = useState(false);
  const [link, setLink] = useState<{ url: string; expiresAt?: string } | null>(null);
  const waitingSince = useRef(0);

  const status = useQuery({
    queryKey: TELEGRAM_STATUS_KEY,
    queryFn: () => api.telegramStatus(),
    enabled,
    staleTime: waiting ? 0 : 30_000,
    retry: false,
    refetchOnWindowFocus: true,
    refetchInterval: () =>
      waiting && Date.now() - waitingSince.current < WAIT_FOR_LINK_MS ? 3000 : false,
  });
  /** null until the shop has answered: an unknown is no reason to say Telegram is off. */
  const reachable = status.data ? telegramReachesMember(status.data) : null;

  useEffect(() => {
    if (reachable !== false || link) return;
    let alive = true;
    api
      .telegramLink()
      .then((res) => {
        if (alive) {
          setLink({
            url: res.deep_link,
            ...(res.expires_at ? { expiresAt: res.expires_at } : {}),
          });
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [reachable, link]);

  useEffect(() => {
    if (waiting && reachable) setWaiting(false);
  }, [waiting, reachable]);

  const connect = useCallback(() => {
    waitingSince.current = Date.now();
    setWaiting(true);
    setFailed(false);
    if (telegramLinkUsable(link)) {
      openTelegram(link!.url);
      return;
    }
    void api
      .telegramLink()
      .then((res) => {
        setLink({ url: res.deep_link, ...(res.expires_at ? { expiresAt: res.expires_at } : {}) });
        openTelegram(res.deep_link);
      })
      .catch(() => {
        setWaiting(false);
        setFailed(true);
      });
  }, [link]);

  return {
    reachable,
    blocked: Boolean(status.data?.blocked),
    username: status.data?.telegram_username ?? null,
    /** Any answer at all, a failure included. */
    settled: !status.isLoading,
    waiting,
    failed,
    connect,
  };
}
