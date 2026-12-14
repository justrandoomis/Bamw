/**
 * The chat's rarely used parts, loaded when they are about to be shown.
 *
 * Opening the chat used to download all of them: the order, account and
 * rating cards (only order threads have them), the four sheets behind the
 * bottom bar (the product search index, the wallet and its whole top-up
 * modal), the invoice, the history drawer, the delivery-problem sheet, the
 * picture viewer and the guests' in-page assistant. Each is its own chunk now;
 * the `preload…` functions start a download early when it is clearly coming
 * (an order thread is open, a finger is on the bottom bar), so the part is
 * usually there by the time it is drawn.
 */
import { lazyWithRetry } from "@/lib/lazyRetry";

const cards = {
  order: () => import("./DigitalOrderCard"),
  account: () => import("./AccountCard"),
  rating: () => import("./RatingCard"),
};

export const LazyDigitalOrderCard = lazyWithRetry(() =>
  cards.order().then((mod) => ({ default: mod.DigitalOrderCard })),
);
export const LazyAccountCard = lazyWithRetry(() =>
  cards.account().then((mod) => ({ default: mod.AccountCard })),
);
export const LazyRatingCard = lazyWithRetry(() =>
  cards.rating().then((mod) => ({ default: mod.RatingCard })),
);

/** The three in-thread cards, fetched ahead (an order thread is opening). */
export function preloadCards(): void {
  void cards.order().catch(() => {});
  void cards.account().catch(() => {});
  void cards.rating().catch(() => {});
}

const sheets = () => import("./ChatSheets");
export const LazyProductSheet = lazyWithRetry(() =>
  sheets().then((mod) => ({ default: mod.ProductSelectionView })),
);
export const LazyLocationSheet = lazyWithRetry(() =>
  sheets().then((mod) => ({ default: mod.LocationSelectionView })),
);
export const LazyWalletSheet = lazyWithRetry(() =>
  sheets().then((mod) => ({ default: mod.WalletView })),
);
export const LazyOrderSheet = lazyWithRetry(() =>
  sheets().then((mod) => ({ default: mod.OrderSelectionView })),
);
/** The bottom bar's sheets, fetched at the first touch of the bar. */
export function preloadSheets(): void {
  void sheets().catch(() => {});
}

export const LazyHistoryDrawer = lazyWithRetry(() => import("./HistoryDrawer"));
export function preloadHistory(): void {
  void import("./HistoryDrawer").catch(() => {});
}

export const LazyInvoiceModal = lazyWithRetry(() => import("./InvoiceModal"));
export const LazyDeliveryIssueSheet = lazyWithRetry(() => import("./DeliveryIssueSheet"));
export const LazyImageViewer = lazyWithRetry(() =>
  import("./ImageViewer").then((mod) => ({ default: mod.ImageViewer })),
);
