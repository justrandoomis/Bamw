import { useDeferredValue, useEffect, useState, useMemo, useRef } from "react";
import { playSound } from "../utils/audio";
import {
  Search,
  ChevronRight,
  Shield,
  Globe,
  Wallet,
  User,
  Palette,
  MapPin,
  Moon,
  Sun,
  Music,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useNavigate } from "@tanstack/react-router";
import { useI18n } from "../i18n";
import { useAuth } from "../hooks/useAuth";
import LanguageCurrencyModal from "./LanguageCurrencyModal";
import FlowerMenu from "./FlowerMenu";
import { cdnImage } from "@/lib/img";
import NintendoCover from "@/components/NintendoCover";
import { useSettingsStore } from "../store/useSettingsStore";
import { LANG_COOKIE, THEME_COOKIE, langFromPhone, readCookie, writeCookie } from "../lib/prefs";

/*
  The search engine is its own chunk, fetched once the page is idle or the
  box is touched — whichever comes first.

  It is on every page (this header is), and with its Arabic name dictionary it
  is the kind of code nobody needs to paint a page: in the first-load bundle
  it was parsed by every visitor, most of whom never search. Kept in a module
  variable so a new page's header does not fetch it again.
*/
type SearchEngine = typeof import("@/lib/search/products");
let searchEngine: Promise<SearchEngine> | null = null;
const loadSearchEngine = () => (searchEngine ??= import("@/lib/search/products"));

export default function Header({
  currentView,
  onBack,
  onNavigate,
  products = [],
}: {
  currentView: string;
  onBack: () => void;
  onNavigate: (view: string) => void;
  products?: any[];
}) {
  const isHome = currentView === "home";
  /*
    The search box belongs on every page, not only the home one.

    It was `isHome ? <form/> : <div className="flex-1"/>` — so a customer
    looking at a game, a category, their cart or the bundles list had a blank
    spacer where the box is, and the only way to search was to go back to the
    home page first. That is most of what "the search does not work" means in
    practice: on the screen where you think of another game, there is no search
    at all.

    The one exception is `/search` itself, which has its own box and its own
    query — two boxes disagreeing about what was typed is worse than one.
  */
  const showSearch = currentView !== "search";
  // The profile / settings menu belongs on every screen, not just a few.
  const showProfile = true;

  const navigate = useNavigate();
  const { t, lang } = useI18n();
  const { user, updateProfile } = useAuth();
  const [isLangCurrencyOpen, setIsLangCurrencyOpen] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [isSearchFocused, setIsSearchFocused] = useState(false);
  /* -1 means "nothing highlighted"; Enter then goes to the results page. */
  const [activeIndex, setActiveIndex] = useState(-1);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const { soundEnabled, musicEnabled, setSoundEnabled, setMusicEnabled } = useSettingsStore();

  /*
    First visit for a signed-in member: their registered phone number is a
    better signal than the browser locale. An Arab dial code means Arabic,
    anything else English. An explicit choice (cookie) always wins.
  */
  useEffect(() => {
    if (typeof document === "undefined") return;
    if (readCookie(LANG_COOKIE)) return;
    const guess = langFromPhone((user as any)?.phone);
    if (!guess || guess === lang) return;
    writeCookie(LANG_COOKIE, guess);
    useI18n.setState({ lang: guess as never });
  }, [user, lang]);

  const handleSelectTheme = (themeId: string, isDark: boolean) => {
    playSound("bumper_end", 0.6);
    writeCookie(THEME_COOKIE, themeId);
    if (typeof document !== "undefined") {
      document.documentElement.dataset["theme"] = themeId;
      document.documentElement.classList.toggle("dark", isDark);
      document.documentElement.style.colorScheme = isDark ? "dark" : "light";
    }
    if (user && updateProfile) {
      updateProfile.mutate({ settings: { theme: themeId } });
    }
  };

  // persisted language only after hydration — avoids SSR/client text mismatch
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);

  /*
    A solid bar, except over the home page's banner.

    The bar was transparent on every page — styled for the dark banner at the
    top of the home page — so on every other page, and on the home page once
    scrolled, text ran behind it and showed through its see-through search box
    and buttons. Now it is the page's own colour with a hairline under it, in
    every theme pack; only the home page, at the very top, still lets its
    banner run under a transparent bar.
  */
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    if (!isHome || typeof window === "undefined") return;
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [isHome]);
  const overlay = isHome && !scrolled;
  const chip = overlay
    ? "bg-black/30 text-white border border-white/20"
    : "bg-card text-foreground border border-border";

  /*
    The dropdown used to be `title.includes(q) || titleEn.includes(q)`, and
    production made that worthless: every product has the same English string
    in both fields, so the test ran twice on one value, and the Arabic name —
    which 133 of the 150 products have — was not in the payload at all. In a
    shop whose every screen is Arabic, «زيلدا» found nothing.

    Now the catalogue is scored: folded Arabic, typos forgiven, run-together
    spellings, and every word the customer typed has to land somewhere. See
    src/lib/search/products.ts.

    Indexed once per catalogue, not once per keystroke: folding and stemming
    150 products costs roughly twice what answering a query does, and paying
    that on every letter is what turns a search box into a stuttering one on a
    mid-range phone.

    And not until the box is touched. That note was written about 150 products;
    the catalogue is now about 1,710, and measured at 56ms to index on a
    desktop — several times that on the phones most of this shop's customers
    use. Paying it in one piece on every page load, for every visitor, is the
    wrong trade now that the box is on every page. It is now built in idle
    slices of a few milliseconds once the catalogue is in hand (and costs a
    third of what it did, see relevance.ts), and focus finishes whatever the
    slices have not reached, before the first keystroke.
  */
  const [searchArmed, setSearchArmed] = useState(false);
  /*
    Keyed on the catalogue array itself, and shared.

    It was keyed on the catalogue's version because every refetch used to hand
    this a new array for an unchanged catalogue. That no longer happens — an
    unchanged catalogue keeps its very object (see `lastParsed` in
    useStoreData) — and the version key had a worse problem of its own: the
    index lived in this component, and this header is mounted afresh with
    every page, so each new page rebuilt it on the first touch of the box.
    `catalogueIndex` keeps one per catalogue for the whole visit, and
    `warmCatalogueIndex` builds it in idle moments, a few milliseconds at a
    time, so the first tap does not wait for it.
  */
  const [engine, setEngine] = useState<SearchEngine | null>(null);
  useEffect(() => {
    if (!showSearch || engine) return;
    let cancelled = false;
    const start = () => {
      void loadSearchEngine().then((loaded) => {
        if (!cancelled) setEngine(() => loaded);
      });
    };
    const idle = typeof window.requestIdleCallback === "function";
    const handle = idle
      ? window.requestIdleCallback(start, { timeout: 4000 })
      : window.setTimeout(start, 1500);
    return () => {
      cancelled = true;
      if (idle) window.cancelIdleCallback(handle);
      else window.clearTimeout(handle);
    };
  }, [showSearch, engine]);
  useEffect(
    () => engine?.warmCatalogueIndex(products as Record<string, unknown>[]),
    [engine, products],
  );
  const searchIndex = useMemo(
    () =>
      engine && searchArmed ? engine.catalogueIndex(products as Record<string, unknown>[]) : [],
    [engine, products, searchArmed],
  );

  /*
    The box shows each letter at once; the list follows a beat behind.

    Scoring the catalogue runs on every keystroke, and on a phone a long
    query is tens of milliseconds of it. Deferred, React paints the typed
    letter first and works out the list in a render it can drop as soon as
    the next letter arrives — so fast typing is never held up by results for a
    query that is already out of date.
  */
  const deferredQuery = useDeferredValue(searchQuery);
  const searchResults = useMemo(() => {
    if (!engine || !deferredQuery.trim()) return [];
    return engine
      .searchProducts(searchIndex, deferredQuery, { limit: 6 })
      .map((row) => row.product as any);
  }, [engine, deferredQuery, searchIndex]);

  /*
    «هل تقصد…» — an empty box is the one answer that never helps. When nothing
    matches, the nearest query that does, and what it finds.
  */
  const suggestion = useMemo(() => {
    if (!engine || !deferredQuery.trim() || searchResults.length > 0 || !searchIndex.length) {
      return null;
    }
    return engine.suggestSearch(searchIndex, deferredQuery, { limit: 4 });
  }, [engine, deferredQuery, searchIndex, searchResults.length]);
  /* What the list shows, and what the arrow keys walk: the answers, or the suggestion's. */
  const listed = useMemo(
    () =>
      searchResults.length > 0
        ? searchResults
        : (suggestion?.results.map((row) => row.product as any) ?? []),
    [searchResults, suggestion],
  );

  /* A highlight that outlived the list it pointed into would open the wrong game. */
  useEffect(() => setActiveIndex(-1), [searchQuery]);

  const openProduct = (product: any) => {
    playSound("hover_s", 0.6);
    onNavigate(`product/${product.id}`);
    setSearchQuery("");
    setIsSearchFocused(false);
  };

  const showAllResults = () => {
    const q = searchQuery.trim();
    if (!q) return;
    playSound("bumper_end", 0.6);
    searchInputRef.current?.blur();
    setIsSearchFocused(false);
    void navigate({ to: "/search", search: { q } });
  };

  /**
   * Arrow keys walk the list, Enter takes the highlighted game — or, when
   * nothing is highlighted, the whole result set on its own page.
   */
  const onSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (listed.length === 0) return;
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      // Wraps through -1, so arrowing off either end returns to the typed text.
      setActiveIndex((current) => {
        const next = current + step;
        if (next < -1) return listed.length - 1;
        if (next >= listed.length) return -1;
        return next;
      });
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      const active = activeIndex >= 0 ? listed[activeIndex] : undefined;
      if (active) openProduct(active);
      else showAllResults();
      return;
    }
    if (event.key === "Escape") {
      setIsSearchFocused(false);
      searchInputRef.current?.blur();
    }
  };

  const defaultAddress = user?.addresses?.find((a) => a.isDefault) ?? user?.addresses?.[0];

  const menuItems = [
    {
      label: t("اللغة والعملة"),
      icon: <Globe className="w-5 h-5" />,
      onClick: () => {
        playSound("bumper_end", 0.6);
        setIsLangCurrencyOpen(true);
      },
    },
    {
      label: t("المحفظة"),
      icon: <Wallet className="w-5 h-5" />,
      onClick: () => {
        playSound("bumper_end", 0.6);
        onNavigate("wallet");
      },
    },
    {
      label: t("الملف الشخصي"),
      icon: <User className="w-5 h-5" />,
      onClick: () => {
        playSound("user", 0.6);
        onNavigate("profile");
      },
    },
    {
      label: t("لون الخلفية والتخصيص"),
      icon: <Palette className="w-5 h-5" />,
      onClick: () => {
        playSound("bumper_end", 0.6);
      },
      subItems: [
        {
          label: musicEnabled ? t("إيقاف الموسيقى") : t("تشغيل الموسيقى"),
          icon: <Music className={`w-5 h-5 ${!musicEnabled ? "opacity-50" : ""}`} />,
          onClick: () => {
            setMusicEnabled(!musicEnabled);
            if (soundEnabled) playSound("switch_click", 0.6);
          },
        },
        {
          label: soundEnabled ? t("إيقاف أصوات النظام") : t("تشغيل أصوات النظام"),
          icon: soundEnabled ? (
            <Volume2 className="w-5 h-5" />
          ) : (
            <VolumeX className="w-5 h-5 opacity-50" />
          ),
          onClick: () => {
            setSoundEnabled(!soundEnabled);
            if (!soundEnabled) playSound("turn_on", 0.6);
          },
        },
        {
          label: t("الوضع الداكن"),
          icon: <Moon className="w-5 h-5" />,
          onClick: () => handleSelectTheme("midnight", true),
        },
        {
          label: t("الوضع الفاتح"),
          icon: <Sun className="w-5 h-5" />,
          onClick: () => handleSelectTheme("cream", false),
        },
      ],
    },
    {
      label: t("العنوان"),
      icon: <MapPin className="w-5 h-5" />,
      onClick: () => {
        playSound("bumper_end", 0.6);
        onNavigate("profile");
      },
      subItems: [
        {
          label: defaultAddress
            ? `${defaultAddress.label} — ${defaultAddress.city}`
            : t("العنوان الافتراضي"),
          icon: <span className="text-xs font-bold">🏠</span>,
          onClick: () => {
            playSound("bumper_end", 0.6);
            void navigate({ to: "/profile", search: { address: "default" } });
          },
        },
        {
          label: t("اضافة عنوان"),
          icon: <span className="text-xs font-bold">+</span>,
          onClick: () => {
            playSound("bumper_end", 0.6);
            void navigate({ to: "/profile", search: { address: "add" } });
          },
        },
      ],
    },
  ];

  return (
    <>
      {/* The header floats over page content, so the bar itself must not eat
          pointer events — only its actual controls do. */}
      <header
        dir="ltr"
        className={`z-50 fixed top-0 inset-x-0 w-full transition-all duration-300 transform-gpu ${
          isMenuOpen ? "bottom-0 pointer-events-auto" : "pointer-events-none"
        }`}
      >
        <div
          data-header-bar={overlay ? "overlay" : "solid"}
          className={`w-full pt-[env(safe-area-inset-top)] transition-colors duration-200 ${
            overlay
              ? "border-b border-transparent bg-transparent"
              : /* Clay: the bar lifts off the page on a soft shadow, no hairline. */
                "pointer-events-auto border-b border-transparent bg-[var(--page)] shadow-[0_10px_28px_-22px_var(--clay-drop)]"
          }`}
        >
          <div
            className="mx-auto max-w-6xl px-3 sm:px-4 h-16 flex items-center gap-2 sm:gap-3 w-full [&>*]:pointer-events-auto relative"
            dir="ltr"
          >
            {!isHome && (
              <button
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  playSound("bumper_end", 0.6);
                  onBack();
                }}
                className={`p-2 rounded-full shadow-sm active:scale-95 transition-transform shrink-0 ${chip}`}
                aria-label="Back"
              >
                <ChevronRight className="w-5 h-5 rtl:rotate-180" />
              </button>
            )}

            {showSearch ? (
              <div
                className={`min-w-0 flex-1 relative transition-all duration-300 z-0 ${isMenuOpen ? "opacity-30 blur-sm !pointer-events-none [&_*]:!pointer-events-none" : "opacity-100"}`}
              >
                <form
                  role="search"
                  onSubmit={(e) => {
                    e.preventDefault();
                    showAllResults();
                  }}
                >
                  <input
                    ref={searchInputRef}
                    type="search"
                    inputMode="search"
                    enterKeyHint="search"
                    autoComplete="off"
                    role="combobox"
                    aria-expanded={isSearchFocused && listed.length > 0}
                    aria-controls={
                      isSearchFocused && searchQuery.trim() ? "header-search-results" : undefined
                    }
                    aria-activedescendant={
                      activeIndex >= 0 ? `header-search-option-${activeIndex}` : undefined
                    }
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onFocus={() => {
                      setIsSearchFocused(true);
                      // Builds the index, once, the first time anyone means to search.
                      setSearchArmed(true);
                      if (!engine) {
                        void loadSearchEngine().then((loaded) => setEngine(() => loaded));
                      }
                    }}
                    /* The delay lets a click on a result land before the list unmounts. */
                    onBlur={() => setTimeout(() => setIsSearchFocused(false), 200)}
                    onKeyDown={onSearchKeyDown}
                    placeholder={t("بحث ذكي عن الألعاب...")}
                    aria-label={t("بحث ذكي عن الألعاب...")}
                    suppressHydrationWarning
                    className={`w-full h-10 rounded-full outline-none px-4 ps-10 text-sm transition-all shadow-sm ${
                      overlay
                        ? "bg-black/30 border border-white/20 text-white placeholder-white/70 focus:border-white focus:bg-black/40"
                        : /* A field is clay pressed in: a well in the bar, not a pill on it. */
                          "clay-well bg-card/70 border border-transparent text-foreground placeholder:text-muted-foreground focus:border-primary/50 focus:bg-card"
                    }`}
                  />
                </form>
                <Search
                  className={`absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 pointer-events-none ${
                    overlay ? "text-white" : "text-muted-foreground"
                  }`}
                />

                {isSearchFocused && searchQuery.trim().length > 0 && (
                  <div
                    id="header-search-results"
                    role="listbox"
                    className="absolute top-full mt-2 left-0 right-0 bg-popover text-popover-foreground border border-border rounded-2xl overflow-hidden shadow-2xl animate-in fade-in slide-in-from-top-2 duration-200 z-50"
                  >
                    {searchResults.length === 0 && suggestion && (
                      <button
                        type="button"
                        onClick={() => {
                          playSound("bumper_end", 0.6);
                          setSearchQuery(suggestion.query);
                          searchInputRef.current?.focus();
                        }}
                        className="w-full px-4 pt-3 pb-2 text-start text-xs font-bold text-muted-foreground hover:text-foreground transition-colors"
                        dir={lang === "ar" || lang === "ku" ? "rtl" : "ltr"}
                      >
                        {t("هل تقصد")}{" "}
                        <span className="text-foreground" dir="auto">
                          «{suggestion.query}»
                        </span>
                        {lang === "ar" || lang === "ku" ? "؟" : "?"}
                      </button>
                    )}
                    {listed.map((p, index) => (
                      <button
                        key={p.id}
                        id={`header-search-option-${index}`}
                        role="option"
                        aria-selected={index === activeIndex}
                        type="button"
                        onPointerEnter={() => setActiveIndex(index)}
                        onClick={() => openProduct(p)}
                        className={`w-full flex items-center gap-3 p-3 transition-colors border-b border-border last:border-0 text-left ${
                          index === activeIndex ? "bg-muted" : "hover:bg-muted/70"
                        }`}
                      >
                        <NintendoCover
                          product={p as Record<string, unknown>}
                          usage="listing-card"
                          ratio={1}
                          squareFrame
                          className="w-10 h-10 rounded-lg bg-muted shrink-0"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="text-foreground font-bold text-sm truncate" dir="ltr">
                            {p.titleEn || p.english_name || p.title}
                          </div>
                          {/* The name they typed, when it is not the name shown above. */}
                          {p.titleAr && p.titleAr !== (p.titleEn || p.title) && (
                            <div className="text-muted-foreground text-[11px] truncate" dir="rtl">
                              {p.titleAr}
                            </div>
                          )}
                        </div>
                      </button>
                    ))}

                    {listed.length === 0 ? (
                      <div className="p-4 text-center text-xs font-bold text-muted-foreground">
                        {engine ? t("لا توجد نتائج") : t("جارٍ البحث...")}
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={showAllResults}
                        className="w-full p-3 text-center text-xs font-bold text-foreground/80 hover:bg-muted transition-colors border-t border-border"
                      >
                        {t("عرض كل النتائج")}
                      </button>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="flex-1" />
            )}

            {isHome && user?.isAdmin && (
              <button
                style={{ visibility: isMenuOpen ? "hidden" : "visible" }}
                onPointerDown={() => {
                  playSound("bumper_end", 0.6);
                  navigate({ to: "/admin" });
                }}
                className={`w-10 h-10 rounded-full flex items-center justify-center shadow-sm transition-colors shrink-0 ${chip}`}
                title={t("لوحة الإدارة")}
                suppressHydrationWarning
              >
                <Shield className="w-5 h-5" />
              </button>
            )}

            <button
              type="button"
              aria-label={t("المحفظة")}
              style={{ visibility: isMenuOpen ? "hidden" : "visible" }}
              onClick={() => {
                playSound("bumper_end", 0.6);
                onNavigate("wallet");
              }}
              className={`flex size-11 shrink-0 cursor-pointer touch-manipulation items-center justify-center rounded-full shadow-sm active:scale-95 ${chip}`}
            >
              <Wallet className="size-5" aria-hidden />
            </button>

            {showProfile && (
              <FlowerMenu
                className="z-[60] shrink-0"
                menuItems={menuItems}
                startAngle={90}
                endAngle={180}
                togglerSize={48}
                itemSize={40}
                petalGap={76}
                backgroundColor="rgba(0, 0, 0, 0.55)"
                iconColor="white"
                onOpenChange={setIsMenuOpen}
              >
                <div
                  className={`h-12 w-12 rounded-full overflow-hidden border-2 shrink-0 shadow-md relative group flex items-center justify-center ${
                    overlay ? "border-white/25 bg-white/10" : "border-border bg-muted"
                  }`}
                >
                  {user?.avatar ? (
                    <img
                      src={user.avatar}
                      alt={user.name || "Profile"}
                      className="w-full h-full object-cover transition-transform group-hover:scale-110"
                    />
                  ) : (
                    <User
                      className={`w-6 h-6 ${overlay ? "text-white/50" : "text-muted-foreground"}`}
                    />
                  )}

                  <div className="absolute inset-0 bg-black/20 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                    <span className="text-[10px] font-bold text-white uppercase">
                      {hydrated ? lang : ""}
                    </span>
                  </div>
                </div>
              </FlowerMenu>
            )}
          </div>
        </div>
      </header>

      <LanguageCurrencyModal
        isOpen={isLangCurrencyOpen}
        onClose={() => setIsLangCurrencyOpen(false)}
      />
    </>
  );
}
