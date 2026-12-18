/**
 * «مشترياتي»: the member's games and their orders, as two tabs of one screen.
 *
 * `/library` opens on «ألعابي» — every item the member bought, searchable,
 * with the delivered account a tap away. `/orders` opens on «طلباتي» — the
 * order list as it always was. Each tab is its own address, so a link (the
 * assistant's «افتح طلباتي (/orders)», a bookmark, the back button) lands on
 * the tab it means.
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { Gamepad2, Package } from "lucide-react";

import OrderList from "@/components/orders/OrderList";
import { useAuth } from "@/hooks/useAuth";
import { tr } from "@/i18n";
import { api } from "@/lib/api";
import { rememberAfterSignIn } from "@/lib/signInReturn";
import { cn } from "@/lib/utils";

import PurchaseGrid from "./PurchaseGrid";

export type PurchasesTab = "games" | "orders";

const TAB_PATH: Record<PurchasesTab, "/library" | "/orders"> = {
  games: "/library",
  orders: "/orders",
};

export default function PurchasesView({ tab }: { tab: PurchasesTab }) {
  const navigate = useNavigate();
  const { user, isLoading: isAuthLoading } = useAuth();
  const queryClient = useQueryClient();

  const ordersQuery = useQuery({
    queryKey: ["orders"],
    queryFn: () => api.orders(),
    enabled: Boolean(user) && tab === "orders",
    refetchInterval: tab === "orders" ? 15_000 : false,
  });

  if (!isAuthLoading && !user) {
    return (
      <div
        data-purchases-signed-out=""
        className="mx-auto max-w-md space-y-3 px-6 py-20 text-center"
      >
        <div className="mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-full bg-muted">
          <Gamepad2 className="h-10 w-10 text-muted-foreground" />
        </div>
        <h2 className="text-xl font-black text-foreground">{tr("سجل الدخول")}</h2>
        <p className="mb-8 text-sm text-muted-foreground">
          {tr("سجّل الدخول لترى ألعابك وطلباتك وبيانات حساباتك في مكان واحد.")}
        </p>
        <button
          type="button"
          onClick={() => {
            rememberAfterSignIn(TAB_PATH[tab]);
            void navigate({ to: "/auth" });
          }}
          className="min-h-12 w-full rounded-2xl bg-[var(--brand-red)] py-4 text-sm font-black text-white shadow-lg shadow-rose-500/20 transition-all active:scale-[0.98]"
        >
          {tr("تسجيل الدخول")}
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl px-4 pt-6 pb-10">
      <div className="mb-5">
        <h1 className="mb-1 text-3xl font-black text-foreground">{tr("مشترياتي")}</h1>
        <p className="text-sm font-bold text-muted-foreground">
          {tab === "games"
            ? tr("كل ما اشتريته، وبيانات حساباتك بضغطة واحدة")
            : tr("إدارة طلباتك ومتابعة تسليم الحسابات")}
        </p>
      </div>

      <nav
        aria-label={tr("مشترياتي")}
        className="mb-5 grid grid-cols-2 gap-1 rounded-2xl border border-border/60 bg-card p-1"
      >
        {(["games", "orders"] as const).map((id) => {
          const active = id === tab;
          const Icon = id === "games" ? Gamepad2 : Package;
          return (
            <Link
              key={id}
              to={TAB_PATH[id]}
              replace
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex min-h-11 items-center justify-center gap-2 rounded-xl text-sm font-black transition-colors",
                active
                  ? "bg-foreground text-background shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="h-4 w-4" aria-hidden />
              {id === "games" ? tr("ألعابي") : tr("طلباتي")}
            </Link>
          );
        })}
      </nav>

      {tab === "games" ? (
        <PurchaseGrid enabled={Boolean(user)} authLoading={isAuthLoading} />
      ) : (
        <OrderList
          orders={ordersQuery.data?.orders ?? []}
          isLoading={ordersQuery.isLoading || isAuthLoading}
          guarantees={ordersQuery.data?.guarantees}
          onGuaranteeChanged={() => {
            void ordersQuery.refetch();
            /* The refund is in the wallet: the balance in the header follows. */
            for (const name of ["me", "wallet", "banana-balance"]) {
              void queryClient.invalidateQueries({ queryKey: [name] });
            }
          }}
        />
      )}
    </div>
  );
}
