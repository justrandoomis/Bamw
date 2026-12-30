import {
  createFileRoute,
  Link,
  useCanGoBack,
  useNavigate,
  useRouter,
} from "@tanstack/react-router";
import { MessageSquareLock } from "lucide-react";

import ChatView from "@/components/ChatView";
import { useIsPhone, usePhoneFrame } from "@/components/admin/inbox/usePhoneFrame";
import { useAuth } from "@/hooks/useAuth";
import { tr } from "@/i18n";
import { pageTitle } from "@/lib/pageTitle";
import { chatSearch, rememberAfterSignIn } from "@/lib/signInReturn";

export const Route = createFileRoute("/chat")({
  validateSearch: chatSearch,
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
  // Router search also contains unvalidated keys inherited from the URL.
  const search = chatSearch(Route.useSearch());
  const { user, isLoading, isFetching } = useAuth();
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

  // Plain /chat still serves guests. A specific order or support conversation
  // must wait for the website session before ChatView requests its messages.
  if (!user && (search.initialOrderId || search.ticket)) {
    return (
      <main className="grid min-h-dvh place-items-center px-6 py-10 text-center">
        {isLoading || isFetching ? (
          <p role="status" className="text-sm text-muted-foreground">
            {tr("جاري التحميل...")}
          </p>
        ) : (
          <div className="w-full max-w-sm">
            <MessageSquareLock className="mx-auto mb-4 size-10 text-primary" aria-hidden="true" />
            <h1 className="text-xl font-black text-foreground">
              {search.initialOrderId ? tr("محادثة الطلب") : tr("محادثة الدعم")}
            </h1>
            <p className="mt-2 mb-6 text-sm text-muted-foreground">
              {tr("سجّل الدخول لعرض طلباتك ومحادثاتك مع الدعم.")}
            </p>
            <button
              type="button"
              className="min-h-12 w-full rounded-2xl bg-primary font-bold text-primary-foreground"
              onClick={() => {
                const selection = search.initialOrderId
                  ? `initialOrderId=${search.initialOrderId}`
                  : `ticket=${search.ticket}`;
                rememberAfterSignIn(`/chat?${selection}`);
                void navigate({ to: "/auth", replace: true });
              }}
            >
              {tr("تسجيل الدخول والمتابعة")}
            </button>
            <Link
              to="/"
              replace
              className="mt-2 inline-flex min-h-11 items-center px-4 text-sm font-bold"
            >
              {tr("العودة إلى المتجر")}
            </Link>
          </div>
        )}
      </main>
    );
  }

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
