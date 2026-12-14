import { checkAdminAccess } from "@/lib/admin-access.functions";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { pageTitle } from "@/lib/pageTitle";

/**
 * `/admin/orders` is the orders screen inside the admin.
 *
 * It used to be a second copy of that screen in a frame of its own — its own
 * top bar, its own «back to the dashboard» and «support inbox» links, and no
 * bottom navigation — so an admin who landed here (an old bookmark, a link
 * pasted in a chat) was outside the admin's frame and its back gesture. It
 * now hands over to the one orders screen, `/admin?tab=orders`, after the same
 * server-side gate: a non-admin is still sent away before anything loads.
 */
export const Route = createFileRoute("/admin/orders")({
  beforeLoad: async () => {
    const { isAdmin, signedIn } = await checkAdminAccess();
    if (!isAdmin) {
      throw redirect({ to: signedIn ? "/" : "/auth" });
    }
    throw redirect({ to: "/admin", search: { tab: "orders" } as never, replace: true });
  },
  head: () => ({
    meta: [
      { title: pageTitle("إدارة الطلبات والمبيعات — إدارة بنانا ستور") },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: () => null,
});
