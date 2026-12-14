import { Copy, Lightbulb, Send, Sparkles } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import { playSound } from "@/utils/audio";
import { safeStringify } from "@/utils/safeJson";

import {
  AdminPage,
  Button,
  EmptyState,
  IconButton,
  Panel,
  Section,
  SelectInput,
  Skeleton,
  StatusBadge,
  type Tone,
} from "./kit";

interface ActionItem {
  label: string;
  tab: string;
  badge?: string;
}

interface AdvisorMessage {
  id: string;
  role: "user" | "advisor";
  text: string;
  summary?: string;
  actionableTips?: string[];
  suggestedActions?: ActionItem[];
  healthScore?: number;
  sentiment?: "positive" | "attention" | "opportunity" | "critical";
  timestamp: string;
}

const STRATEGY_MODES = [
  { id: "general", label: "استشارة عامة" },
  { id: "growth", label: "نمو المبيعات" },
  { id: "inventory", label: "المخزون والتسعير" },
  { id: "marketing", label: "التسويق والإعلانات" },
  { id: "operations", label: "العمليات والتوصيل" },
];

const PRESET_PROMPTS = [
  { label: "تقرير فحص شامل للمتجر", mode: "general" },
  { label: "كيف أزيد مبيعات الألعاب والأجهزة هذا الأسبوع؟", mode: "growth" },
  { label: "حلّل نواقص المخزون واقترح كميات التموين", mode: "inventory" },
  { label: "اكتب نص إعلان لوسائل التواصل", mode: "marketing" },
  { label: "خطة لتسريع تجهيز وشحن الطلبات", mode: "operations" },
];

const SENTIMENT_TONE: Record<NonNullable<AdvisorMessage["sentiment"]>, Tone> = {
  positive: "success",
  attention: "warning",
  opportunity: "info",
  critical: "danger",
};

const clock = () =>
  new Date().toLocaleTimeString("ar-IQ-u-nu-latn", { hour: "2-digit", minute: "2-digit" });

/** The advisor writes `**bold**` now and then; on this screen it is plain text. */
const plain = (text: string) => text.replace(/\*\*/g, "");

/**
 * Ask the store advisor about sales, stock, campaigns or delivery; it answers
 * from the shop's own numbers (`/api/store-advisor`: a report on open, then
 * one reply per question) with steps to take and links to the screens that
 * take them.
 *
 * Embedded at the end of the home screen, and its own screen when
 * `standalone`. A plain conversation: no banner, no live-status badges.
 */
export function StoreAdvisorSection({
  orders = [],
  products = [],
  changeTab,
  standalone = false,
}: {
  orders: any[];
  messages: any[];
  products: any[];
  categories: any[];
  changeTab: (tab: string) => void;
  /** Its own screen (with a page title), instead of a section of another. */
  standalone?: boolean;
}) {
  const [mode, setMode] = useState<string>("general");
  const [promptInput, setPromptInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [opening, setOpening] = useState(true);
  const [messagesHistory, setMessagesHistory] = useState<AdvisorMessage[]>([]);
  const listRef = useRef<HTMLOListElement>(null);

  // Initial audit load on mount
  useEffect(() => {
    fetch("/api/store-advisor")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.audit) {
          setMessagesHistory([
            {
              id: "init-1",
              role: "advisor",
              text: data.audit.reply,
              summary: data.audit.summary,
              actionableTips: data.audit.actionableTips,
              suggestedActions: data.audit.suggestedActions,
              healthScore: data.audit.healthScore,
              sentiment: data.audit.sentiment,
              timestamp: clock(),
            },
          ]);
        }
      })
      .catch(() => {
        const pendingOrders = orders.filter((o) => o.status === "pending" || !o.status).length;
        setMessagesHistory([
          {
            id: "init-default",
            role: "advisor",
            text: `أهلاً بك. أنا مستشار متجرك.\n\nفي المتجر الآن ${orders.length} طلباً و${products.length} منتجاً.\n\nاسألني عن زيادة المبيعات أو ضبط المخزون أو صياغة حملة.`,
            actionableTips: [
              pendingOrders > 0
                ? `متابعة ${pendingOrders} طلبات جديدة معلقة`
                : "المخزون والطلبات بحالة ممتازة",
              "إضافة بنر ترويجي لتنشيط الصفحة الرئيسية",
              "تحديث أسعار وحزم الألعاب الأكثر طلباً",
            ],
            suggestedActions: [
              {
                label: "الطلبات",
                tab: "orders",
                badge: pendingOrders > 0 ? `${pendingOrders}` : undefined,
              },
              { label: "المنتجات", tab: "listings" },
              { label: "البنرات", tab: "banners" },
            ],
            healthScore: 90,
            sentiment: "positive",
            timestamp: clock(),
          },
        ]);
      })
      .finally(() => setOpening(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the opening report is fetched once
  }, []);

  /* The newest reply in view, inside the conversation's own scroll. */
  useEffect(() => {
    const list = listRef.current;
    if (list && messagesHistory.length > 1)
      list.scrollTo({ top: list.scrollHeight, behavior: "smooth" });
  }, [messagesHistory.length, isLoading]);

  const handleSendMessage = async (textToSend?: string, selectedMode?: string) => {
    const text = (textToSend || promptInput).trim();
    if (!text || isLoading) return;

    playSound("send_message", 0.4);
    const activeMode = selectedMode || mode;

    const userMsg: AdvisorMessage = {
      id: `user-${Date.now()}`,
      role: "user",
      text,
      timestamp: clock(),
    };

    setMessagesHistory((prev) => [...prev, userMsg]);
    if (!textToSend) setPromptInput("");
    setIsLoading(true);

    try {
      const res = await fetch("/api/store-advisor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: safeStringify({
          prompt: text,
          mode: activeMode,
          history: messagesHistory.slice(-4).map((m) => ({
            role: m.role === "user" ? "user" : "assistant",
            text: m.text,
          })),
        }),
      });

      const data = await res.json();

      setMessagesHistory((prev) => [
        ...prev,
        {
          id: `adv-${Date.now()}`,
          role: "advisor",
          text: data.reply || "تمت معالجة الاستشارة.",
          summary: data.summary,
          actionableTips: data.actionableTips,
          suggestedActions: data.suggestedActions,
          healthScore: data.healthScore,
          sentiment: data.sentiment,
          timestamp: clock(),
        },
      ]);
      playSound("receive_message", 0.5);
    } catch {
      setMessagesHistory((prev) => [
        ...prev,
        {
          id: `adv-${Date.now()}`,
          role: "advisor",
          text: "تعذّر الوصول إلى المستشار الآن. نصيحة عامة: ركّز على سرعة الرد على طلبات المشترين، ووفّر حزماً للألعاب الأكثر طلباً.",
          actionableTips: [
            "متابعة شحن الطلبات المعلقة",
            "إضافة عروض وبنرات لألعاب الشهر",
            "تفعيل مكافآت نقاط الموز لجذب الزوار",
          ],
          suggestedActions: [
            { label: "الطلبات", tab: "orders" },
            { label: "المنتجات", tab: "listings" },
          ],
          healthScore: 85,
          sentiment: "positive",
          timestamp: clock(),
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const copy = (text: string) => {
    void navigator.clipboard
      ?.writeText(plain(text))
      .then(() => toast.success("نُسخ الرد."))
      .catch(() => toast.error("تعذّر النسخ."));
  };

  const asked = messagesHistory.some((m) => m.role === "user");

  const body = (
    <Panel flush>
      <ol
        ref={listRef}
        aria-label="المحادثة مع المستشار"
        aria-live="polite"
        className={cn(
          "space-y-4 overflow-y-auto p-4",
          standalone ? "max-h-[62dvh]" : "max-h-[520px]",
        )}
      >
        {opening ? (
          <li className="space-y-2">
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-5/6" />
          </li>
        ) : messagesHistory.length === 0 ? (
          <li>
            <EmptyState
              icon={Sparkles}
              title="اسأل مستشار المتجر."
              description="اكتب سؤالك أو اختر اقتراحاً من الأسفل."
              compact
            />
          </li>
        ) : (
          messagesHistory.map((msg) =>
            msg.role === "user" ? (
              <li key={msg.id} className="flex justify-end">
                <div className="max-w-[85%] rounded-2xl rounded-ee-md bg-muted px-3.5 py-2.5 text-[14.5px] text-foreground">
                  {msg.text}
                  <span className="adm-num mt-1 block text-[11.5px] text-muted-foreground">
                    {msg.timestamp}
                  </span>
                </div>
              </li>
            ) : (
              <li key={msg.id}>
                <AdvisorReply msg={msg} onCopy={copy} changeTab={changeTab} />
              </li>
            ),
          )
        )}
        {isLoading ? (
          <li className="flex items-center gap-2 text-[13.5px] text-muted-foreground">
            <Sparkles className="h-4 w-4 animate-pulse" aria-hidden="true" />
            يحلّل المستشار بيانات المتجر…
          </li>
        ) : null}
      </ol>

      <div className="space-y-3 border-t border-border p-3">
        {!asked ? (
          <div className="flex flex-wrap gap-2" role="group" aria-label="اقتراحات">
            {PRESET_PROMPTS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                disabled={isLoading}
                onClick={() => void handleSendMessage(preset.label, preset.mode)}
                className="inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-start text-[13px] font-semibold text-foreground transition-colors hover:bg-[var(--adm-hover)] disabled:opacity-50"
              >
                <Lightbulb
                  className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
                {preset.label}
              </button>
            ))}
          </div>
        ) : null}
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void handleSendMessage();
          }}
        >
          <div className="w-full sm:w-[190px]">
            <SelectInput
              aria-label="مجال السؤال"
              value={mode}
              onChange={(event) => setMode(event.target.value)}
            >
              {STRATEGY_MODES.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </SelectInput>
          </div>
          <input
            type="text"
            value={promptInput}
            onChange={(e) => setPromptInput(e.target.value)}
            placeholder="اكتب سؤالك للمستشار"
            aria-label="سؤالك للمستشار"
            enterKeyHint="send"
            className="h-11 min-w-0 flex-1 rounded-lg border border-input bg-card px-3 text-[15px] text-foreground placeholder:text-muted-foreground/70 focus:border-[var(--ring)] focus:outline-none focus:ring-[3px] focus:ring-[color-mix(in_oklab,var(--ring)_22%,transparent)] lg:h-10 lg:text-[14px]"
          />
          <Button
            type="submit"
            variant={standalone ? "primary" : "secondary"}
            icon={Send}
            loading={isLoading}
            disabled={!promptInput.trim()}
          >
            اسأل
          </Button>
        </form>
      </div>
    </Panel>
  );

  if (standalone) {
    return (
      <AdminPage
        title="مستشار المتجر"
        subtitle="يجيب من أرقام متجرك عن المبيعات والمخزون والتسويق."
        width="narrow"
      >
        {body}
      </AdminPage>
    );
  }
  return (
    <Section title="مستشار المتجر" description="يجيب من أرقام متجرك عن المبيعات والمخزون والتسويق.">
      {body}
    </Section>
  );
}

function AdvisorReply({
  msg,
  onCopy,
  changeTab,
}: {
  msg: AdvisorMessage;
  onCopy: (text: string) => void;
  changeTab: (tab: string) => void;
}): ReactNode {
  return (
    <article className="space-y-3 rounded-xl border border-border bg-card p-3.5">
      <header className="flex items-start gap-2">
        <div className="min-w-0 flex-1 space-y-1">
          {msg.summary ? (
            <p className="text-[14.5px] font-bold leading-snug text-foreground">
              {plain(msg.summary)}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-1.5">
            {typeof msg.healthScore === "number" ? (
              <StatusBadge tone={msg.sentiment ? SENTIMENT_TONE[msg.sentiment] : "neutral"}>
                صحة المتجر <span className="adm-num">{msg.healthScore}%</span>
              </StatusBadge>
            ) : null}
            <span className="adm-num text-[11.5px] text-muted-foreground">{msg.timestamp}</span>
          </div>
        </div>
        <IconButton icon={Copy} label="نسخ الرد" onClick={() => onCopy(msg.text)} />
      </header>

      <p className="whitespace-pre-wrap text-[14.5px] leading-relaxed text-foreground">
        {plain(msg.text)}
      </p>

      {msg.actionableTips?.length ? (
        <div className="space-y-1.5">
          <h4 className="text-[13px] font-bold text-muted-foreground">خطوات مقترحة</h4>
          <ul className="space-y-1">
            {msg.actionableTips.map((tip, index) => (
              <li key={index} className="flex gap-2 text-[14px] text-foreground">
                <span
                  className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-muted-foreground"
                  aria-hidden="true"
                />
                <span>{plain(tip)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {msg.suggestedActions?.length ? (
        <div className="flex flex-wrap gap-2">
          {msg.suggestedActions.map((action, index) => (
            <Button
              key={`${action.tab}-${index}`}
              variant="secondary"
              size="sm"
              onClick={() => changeTab(action.tab)}
            >
              {action.label}
              {action.badge ? (
                <span className="adm-num rounded-full bg-muted px-1.5 text-[11.5px] font-bold">
                  {action.badge}
                </span>
              ) : null}
            </Button>
          ))}
        </div>
      ) : null}
    </article>
  );
}
