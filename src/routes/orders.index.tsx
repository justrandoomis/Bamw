import { createFileRoute } from "@tanstack/react-router";

import AppShell from "@/components/AppShell";
import PurchasesView from "@/components/purchases/PurchasesView";
import { pageTitle } from "@/lib/pageTitle";

export const Route = createFileRoute("/orders/")({
  head: () => ({
    meta: [
      { title: pageTitle("طلباتي ومحادثات الدعم — بنانا ستور") },
      {
        name: "description",
        content: "تابع كل طلب في محادثة خاصة مع الدعم لتسليم الحسابات ومتابعة الشحن.",
      },
      { property: "og:title", content: "طلباتي ومحادثات الدعم — بنانا ستور" },
      {
        property: "og:description",
        content: "محادثة لكل طلب: الدفع، تسليم الحساب، وتتبع التوصيل.",
      },
    ],
  }),
  component: OrdersPage,
});

/** «مشترياتي ← طلباتي». The games tab of the same screen lives at /library. */
function OrdersPage() {
  return (
    <AppShell currentView="orders">
      <PurchasesView tab="orders" />
    </AppShell>
  );
}
