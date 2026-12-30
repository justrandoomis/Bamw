import { CheckCircle2, Gamepad2, Search, Wallet } from "lucide-react";
import { useState } from "react";
import { useStoreData } from "@/hooks/useStoreData";
import { tr, useI18n } from "@/i18n";
import { serviceText } from "@/lib/service-text";
import { offlineExchangeGame, type ExchangeGame } from "@/lib/disc-exchange";
import { squash as normalizeName } from "@/lib/search/normalize";

export function OfflineInstructions({ lang }: { lang: string }) {
  return serviceText(
    lang,
    "تؤكد الإدارة توفر اللعبة وتفاصيل الاستبدال في العرض. بعد موافقتك وفحص القرص، تسلّمك الإدارة اللعبة دون إيداع رصيد.",
    "The offer confirms game availability and terms. After your approval and the disc inspection, staff deliver the game without adding wallet credit.",
    "Yönetim teklifte oyunun stok durumunu ve koşulları bildirir. Onayınızdan ve disk incelemesinden sonra oyun teslim edilir. Cüzdana bakiye eklenmez.",
    "بەڕێوەبەر لە پێشنیارەکەدا بەردەستبوونی یاری و مەرجەکان پشتڕاست دەکاتەوە. دوای ڕەزامەندی تۆ و پشکنینی دیسک، یارییەکە وەردەگری و باڵانس زیاد ناکرێت.",
  );
}

interface RewardProps {
  offline: boolean;
  onChange: (method: "offline_game" | "store_credit") => void;
  target: ExchangeGame | null;
  onGame: (game: ExchangeGame | null) => void;
}

export function TradeReward({ offline, onChange, target, onGame }: RewardProps) {
  const lang = useI18n((s) => s.lang);
  const options = [
    {
      id: "store_credit",
      label: serviceText(lang, "رصيد المحفظة", "Wallet credit", "Cüzdan bakiyesi", "باڵانسی جزدان"),
      icon: Wallet,
      description: serviceText(
        lang,
        "يُضاف بعد فحص القرص.",
        "Added after inspection.",
        "İncelemeden sonra eklenir.",
        "دوای پشکنین زیاد دەکرێت.",
      ),
    },
    {
      id: "offline_game",
      label: serviceText(lang, "لعبة أوفلاين", "Offline game", "Çevrimdışı oyun", "یاری ئۆفلاین"),
      icon: Gamepad2,
      description: serviceText(
        lang,
        "اختر لعبة من المتجر.",
        "Choose from the store.",
        "Mağazadan bir oyun seçin.",
        "لە فرۆشگا یارییەک هەڵبژێرە.",
      ),
    },
  ] as const;
  return (
    <fieldset className="space-y-3">
      <legend className="font-bold text-base">
        {serviceText(
          lang,
          "ماذا تريد مقابل قرصك؟",
          "What would you like for your disc?",
          "Diskiniz karşılığında ne istersiniz?",
          "لە بەرامبەر دیسکەکەت چی دەوێت؟",
        )}
      </legend>
      <div className="grid grid-cols-2 gap-2">
        {options.map(({ id, label, icon: Icon, description }) => {
          const selected = (id === "offline_game") === offline;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={selected}
              onClick={() => onChange(id)}
              className={`text-start rounded-2xl border p-3 sm:p-4 focus-visible:outline-2 transition-colors ${selected ? "bg-banana/10 border-banana" : "border-border hover:bg-muted/50"}`}
            >
              <span className="flex items-center justify-between gap-1">
                <Icon aria-hidden className="size-5" />
                {selected && <CheckCircle2 className="size-4" aria-hidden />}
              </span>
              <span className="block mt-2 text-sm font-bold">{label}</span>
              <span className="block mt-1 text-xs leading-relaxed text-muted-foreground">
                {description}
              </span>
            </button>
          );
        })}
      </div>
      {offline && (
        <>
          {target ? (
            <div className="rounded-xl bg-muted px-3 flex gap-3 items-center">
              <bdi className="text-sm font-semibold flex-1 min-w-0 py-3 [overflow-wrap:anywhere]">
                {target.title}
              </bdi>
              <button
                type="button"
                className="underline min-h-11 text-sm"
                onClick={() => onGame(null)}
              >
                {tr("تغيير")}
              </button>
            </div>
          ) : (
            <OfflinePicker onSelect={onGame} />
          )}
          <p className="text-xs leading-relaxed text-muted-foreground">
            <OfflineInstructions lang={lang} />
          </p>
        </>
      )}
    </fieldset>
  );
}

function OfflinePicker({ onSelect }: { onSelect: (game: ExchangeGame) => void }) {
  const lang = useI18n((s) => s.lang);
  const { data, isPending, isError, refetch } = useStoreData();
  const [term, setTerm] = useState("");
  const query = normalizeName(term.trim());
  const matches: ExchangeGame[] = [];
  for (const product of data?.products ?? []) {
    if (
      query &&
      !normalizeName(`${product.title} ${product.titleEn || ""} ${product.titleKu || ""}`).includes(
        query,
      )
    )
      continue;
    const game = offlineExchangeGame(product);
    if (game) matches.push(game);
    if (matches.length === 8) break;
  }
  const label = serviceText(
    lang,
    "ابحث عن لعبة أوفلاين تريد استلامها",
    "Search offline games",
    "Çevrimdışı oyun ara",
    "بۆ یاریی ئۆفلاین بگەڕێ",
  );
  return (
    <div className="space-y-2">
      <label className="block text-sm font-bold" htmlFor="trade-target">
        {serviceText(
          lang,
          "اللعبة المطلوبة",
          "Requested game",
          "İstediğiniz oyun",
          "یاریی داواکراو",
        )}
      </label>
      <div className="relative">
        <Search
          aria-hidden
          className="absolute start-3 size-4 top-1/2 -translate-y-1/2 text-muted-foreground"
        />
        <input
          id="trade-target"
          type="search"
          value={term}
          onChange={(e) => setTerm(e.target.value)}
          autoComplete="off"
          maxLength={120}
          placeholder={label}
          className="block w-full rounded-xl border border-border bg-background min-h-12 ps-10 pe-3 text-base"
        />
      </div>
      {isPending ? (
        <p role="status" className="text-sm">
          {tr("جارٍ التحميل…")}
        </p>
      ) : isError ? (
        <button type="button" className="underline min-h-11" onClick={() => void refetch()}>
          {tr("تعذّر تحميل الألعاب، أعد المحاولة")}
        </button>
      ) : matches.length === 0 ? (
        <p role="status" className="text-sm text-muted-foreground">
          {serviceText(
            lang,
            "لم نجد لعبة أوفلاين مطابقة. جرّب اسماً آخر أو اختر الرصيد.",
            "No offline game found. Try another title or choose credit.",
            "Çevrimdışı oyun bulunamadı. Başka bir ad deneyin veya bakiye seçin.",
            "یاریی ئۆفلاین نەدۆزرایەوە. ناوێکی تر تاقی بکەرەوە یان باڵانس هەڵبژێرە.",
          )}
        </p>
      ) : (
        <ul
          className="divide-y divide-border max-h-48 overflow-auto rounded-xl border border-border"
          aria-label={label}
        >
          {matches.map((game) => (
            <li key={game.id}>
              <button
                type="button"
                className="text-start w-full px-3 py-2.5 text-sm min-h-11 font-semibold hover:bg-muted focus-visible:bg-muted [overflow-wrap:anywhere]"
                onClick={() => onSelect(game)}
              >
                <bdi>{game.title}</bdi>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
