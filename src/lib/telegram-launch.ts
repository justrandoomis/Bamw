export interface TelegramLaunchInput {
  initData?: string;
  initDataUnsafe?: { start_param?: unknown; startParam?: unknown };
  search?: string;
  hash?: string;
}

/** Map only known destinations. Never follow a path supplied by a launch parameter. */
export function telegramDestination(param: string): string | null {
  switch (param) {
    case "main":
    case "home":
    case "store":
      return "/";
    case "orders":
    case "support":
    case "wallet":
    case "chat":
      return `/${param}`;
    case "account":
      return "/profile";
    case "notifications":
    case "security":
    case "contests":
    case "referrals":
      return `/telegram/${param}`;
  }
  const match = /^(order|chat|thread|trade|used|gamereq)_([A-Za-z0-9_-]{1,128})$/.exec(param);
  if (!match) return null;
  const [, kind, id] = match;
  switch (kind) {
    case "order":
      return `/chat?initialOrderId=${id}`;
    case "chat":
    case "thread":
      return `/chat?ticket=${id}`;
    // Older alerts link to the admin queues, which must open outside the frame.
    case "trade":
      return "/admin?tab=services_disc_trades";
    case "used":
      return "/admin?tab=used_listings";
    case "gamereq":
      return `/admin?tab=game_requests&gameRequest=${id}`;
    default:
      return null;
  }
}

export type TelegramLaunch =
  | { kind: "page"; path: string }
  | { kind: "wallet"; id: string }
  | { kind: "verify"; reference: string };

/** Read hints for navigation only. The server authenticates the original initData. */
export function resolveTelegramLaunch(input: TelegramLaunchInput): TelegramLaunch {
  const query = new URLSearchParams(input.search ?? "");
  const hash = new URLSearchParams((input.hash ?? "").replace(/^#/, ""));
  const signed = new URLSearchParams(input.initData ?? "");

  const launchData = query.get("tgWebAppData") || hash.get("tgWebAppData");
  const launchParams = launchData ? new URLSearchParams(launchData) : null;

  const candidates: unknown[] = [
    signed.get("start_param"),
    launchParams?.get("start_param"),
    input.initDataUnsafe?.start_param,
    input.initDataUnsafe?.startParam,
    query.get("tgWebAppStartParam"),
    hash.get("tgWebAppStartParam"),
    query.get("session"),
    hash.get("session"),
    query.get("verificationRef"),
    hash.get("verificationRef"),
    query.get("token"),
    hash.get("token"),
    query.get("startapp"),
    hash.get("startapp"),
  ];

  for (const candidate of candidates) {
    if (typeof candidate !== "string") continue;
    const path = telegramDestination(candidate);
    if (path) return { kind: "page", path };
    const wallet = /^wallet_([A-Za-z0-9_-]{1,128})$/.exec(candidate);
    if (wallet) return { kind: "wallet", id: wallet[1] };
    if (/^[A-Za-z0-9_-]{8,128}$/.test(candidate)) {
      return { kind: "verify", reference: candidate };
    }
  }
  return { kind: "page", path: "/" };
}

export function resolveTelegramVerificationReference(input: TelegramLaunchInput): string | null {
  const launch = resolveTelegramLaunch(input);
  return launch.kind === "verify" ? launch.reference : null;
}
