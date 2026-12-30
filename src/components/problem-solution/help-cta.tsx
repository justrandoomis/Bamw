"use client";

import { useQuery } from "@tanstack/react-query";

import { MessageCircle } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { api } from "@/lib/api";
import { tr } from "@/i18n";

/**
 * Closing call to action for anyone whose problem was not covered.
 *
 * ## Where it used to send them
 *
 * `mailto:support@banana.example` — a placeholder domain that does not exist.
 * A customer who read the whole page, found nothing, and pressed the one
 * button offered to them reached a mail client addressed to nowhere.
 *
 * ## Where it sends them now
 *
 * Into the conversation that already knows who they are. A member with an
 * order in progress has a thread where the shop can see what they bought,
 * which account was sent and when — so opening a fresh, unattached ticket
 * throws all of that away and asks them to repeat it. When there is no order,
 * or nobody is signed in, human support is the right destination and the page
 * says so plainly.
 *
 * The lookup is best-effort: this page is public and must render for a signed
 * out visitor, so a failed or unauthorised request simply leaves the general
 * link in place.
 */
export function HelpCta() {
  const { user } = useAuth();
  const { data } = useQuery({
    queryKey: ["help-cta-open-order", user?.id],
    enabled: Boolean(user),
    queryFn: () => api.orders(),
    retry: false,
    staleTime: 60_000,
  });

  /* The newest order that is still going somewhere. */
  const openOrder = (data?.orders ?? [])
    .filter((order) => !["completed", "cancelled"].includes(String(order?.status ?? "")))
    .sort((a, b) => String(b?.createdAt ?? "").localeCompare(String(a?.createdAt ?? "")))[0];

  const href = openOrder?.id ? `/orders/${openOrder.id}` : "/support";
  const label = openOrder?.id ? tr("افتح محادثة طلبك") : tr("تواصل مع الدعم");

  return (
    <aside className="flex flex-col items-start gap-4 rounded-2xl border border-border bg-card p-5 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <h2 className="font-extrabold">{tr("ما لگيت حل مشكلتك؟")}</h2>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
          {tr("اكتب لنا وصف المشكلة ورقم الطلب إن وُجد، وفريق الدعم راح يرجع لك بأسرع وقت.")}
        </p>
      </div>
      <a
        href={href}
        className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-foreground px-4 text-sm font-bold text-background"
      >
        <MessageCircle aria-hidden className="size-4" />
        {label}
      </a>
    </aside>
  );
}
