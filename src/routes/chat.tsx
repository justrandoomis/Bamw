import { createFileRoute, useCanGoBack, useNavigate, useRouter } from "@tanstack/react-router";

import ChatView from "@/components/ChatView";
import { useIsPhone, usePhoneFrame } from "@/components/admin/inbox/usePhoneFrame";
import { pageTitle } from "@/lib/pageTitle";

export const Route = createFileRoute("/chat")({
  // Returning the key unconditionally made it a *required* search param, so
  // every plain `navigate({ to: "/chat" })` in the app stopped type-checking.
  validateSearch: (
    search: Record<string, unknown>,
  ): { initialOrderId?: string; ticket?: string } =>
    typeof search["initialOrderId"] === "string" && search["initialOrderId"]
      ? { initialOrderId: search["initialOrderId"] }
      : typeof search["ticket"] === "string" && /^[\w-]{1,128}$/.test(search["ticket"])
        ? { ticket: search["ticket"] }
        : {},
  head: () => ({
    meta: [
      { title: pageTitle("المحادثة والدعم — بنانا ستور") },
      {
        name: "description",
        content: "تحدث مع فريق بنانا ستور، أرسل منتجات وطلبات وعناوين، واستلم بيانات حسابك بأمان.",
      },
      { property: "og:title", content: "المحادثة والدعم — بنانا ستور" },
      { property: "og:description", content: "دعم مباشر لكل طلباتك في محادثة واحدة." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ChatPage,
});

function ChatPage() {
  const navigate = useNavigate();
  const router = useRouter();
  const canGoBack = useCanGoBack();
  const search = Route.useSearch();
  /*
    On a phone the conversation fills the screen the keyboard leaves.

    `100dvh` and `interactive-widget=resizes-content` do that on Android, but
    iOS ignores both: the keyboard slides over a full-height page, the reply
    box goes under it and the page pans to find it. The admin inbox solved the
    same thing by sizing to the visual viewport, and this is that.
  */
  const isPhone = useIsPhone();
  const phoneFrame = usePhoneFrame(isPhone);
  /*
    Back is back: to the product, the order or the page the member came from.
    It always went home, so a question asked from a product page lost the
    product. A chat opened directly (a link, a notification) still goes home.
  */
  const goBack = () => {
    if (canGoBack) router.history.back();
    else void navigate({ to: "/" });
  };
  return (
    <main
      className={
        isPhone
          ? "fixed inset-x-0 top-0 z-30 w-full overflow-hidden"
          : "h-screen-dynamic w-full overflow-hidden"
      }
      style={phoneFrame}
    >
      <ChatView
        onBack={goBack}
        initialOrderId={search.initialOrderId}
        initialThreadId={search.ticket}
      />
    </main>
  );
}
