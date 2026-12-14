import { useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  AtSign,
  Bell,
  Calendar,
  Camera,
  Check,
  Coins,
  Copy,
  Gamepad2,
  Gift,
  History,
  Loader2,
  LogOut,
  MessageCircle,
  Music,
  Palette,
  ShieldCheck,
  User,
  Volume2,
  VolumeX,
  Wallet,
  Zap,
} from "lucide-react";

import { useAuth } from "../hooks/useAuth";
import { useSettingsStore } from "../store/useSettingsStore";
import { useI18n } from "../i18n";
import { playSound } from "../utils/audio";
import { availableThemes, findTheme, THEME_PACKS } from "../lib/themes";
import { THEME_COOKIE, writeCookie } from "../lib/prefs";
import { useCurrency } from "../context/CurrencyContext";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";
import { useBananaMarket } from "../hooks/useBananaMarket";
import { getDefaultRadioTracks } from "../config/publicAssets";
import { NotificationSettingsPanel } from "@/components/notifications/NotificationSettingsPanel";
import { SecurityRows } from "./settings/AccountSecurity";
import ContactForm from "./settings/ContactForm";
import {
  ActionRow,
  RowDivider,
  RowIcon,
  SaveNote,
  SettingsSection,
  ToggleRow,
  useSaveStates,
} from "./settings/SettingsKit";

/**
 * The member's settings, one screen, phone first.
 *
 * Sections in the order members look for them — who I am, how I get in, what
 * reaches me, how it looks and sounds, my money — with a sticky row of chips
 * that jumps between them. Each field saves itself (on leaving a text field,
 * at once for a choice) and says so beside its label: saving, saved, or why it
 * failed. A save sends only the keys it changed, and the server keeps the rest
 * (see the settings-save test), so two fields saved back to back never undo
 * each other.
 */

const SECTIONS = [
  { id: "account", label: "الحساب" },
  { id: "security", label: "الأمان" },
  { id: "notifications", label: "الإشعارات" },
  { id: "appearance", label: "المظهر" },
  { id: "sound", label: "الصوت" },
  { id: "wallet", label: "المحفظة" },
  { id: "contact", label: "تواصل معنا" },
] as const;

type SectionId = (typeof SECTIONS)[number]["id"];

/** The server's rule for a public handle (`/api/profile`), checked before asking it. */
const USERNAME_PATTERN = /^[a-z0-9_.]{3,20}$/;

export default function ProfileView() {
  const navigate = useNavigate();
  const { user, updateProfile, logout, isLoading } = useAuth();
  const {
    soundEnabled,
    musicEnabled,
    liteMotion,
    musicTrack,
    setSoundEnabled,
    setMusicEnabled,
    setLiteMotion,
    setMusicTrack,
  } = useSettingsStore();
  const { t } = useI18n();
  const { setCurrency, currency: currentCurrency } = useCurrency();
  const { snapshot } = useBananaMarket();
  const { states, track, fail, clear } = useSaveStates();
  const { data: store } = useQuery({
    queryKey: ["catalogue"],
    queryFn: async () => {
      const res = await fetch("/api/data?slim=1");
      return res.json();
    },
    // Only the music picker reads it; nobody with the music off pays for it.
    enabled: musicEnabled,
  });

  const [localName, setLocalName] = useState(user?.name || "");
  const [localUsername, setLocalUsername] = useState(user?.username || "");
  const [localFriendId, setLocalFriendId] = useState(user?.friendId || "");
  const [localBirthDate, setLocalBirthDate] = useState(user?.birthDate || "");
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [notificationsEmpty, setNotificationsEmpty] = useState(false);

  useEffect(() => {
    if (user) {
      setLocalName(user.name || "");
      setLocalUsername(user.username || "");
      setLocalFriendId(user.friendId || "");
      setLocalBirthDate(user.birthDate || "");
    }
  }, [user]);

  const activeSection = useActiveSection();
  const themes = availableThemes(snapshot?.unlockedThemes);
  const activeTheme = findTheme(user?.settings?.theme).id;

  /**
   * Save some fields and show what became of it under `key`. The cache is
   * patched at once and rolled back if the server refuses (useAuth).
   */
  const optimisticUpdate = (key: string, fields: Record<string, unknown>) =>
    track(key, async () => {
      await updateProfile.mutateAsync(fields);
      playSound("bumper_end", 0.6);
    });

  if (isLoading) {
    return (
      <div className="mx-auto flex max-w-2xl flex-col items-center px-4 pb-24 pt-6">
        <div className="mb-4 size-24 animate-pulse rounded-full bg-muted" />
        <div className="mb-2 h-6 w-48 animate-pulse rounded bg-muted" />
        <div className="h-4 w-64 animate-pulse rounded bg-muted" />
      </div>
    );
  }

  const handleUpdateAvatar = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setAvatarBusy(true);
    const formData = new FormData();
    formData.append("file", file);
    await track("avatar", async () => {
      const res = await fetch("/api/upload", { method: "POST", body: formData });
      const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!res.ok || !data.url) throw new Error(data.error || "تعذّر رفع الصورة، حاول مرة أخرى");
      await updateProfile.mutateAsync({ avatar: data.url });
      playSound("bumper_end", 0.6);
    });
    setAvatarBusy(false);
  };

  const saveName = () => {
    const name = localName.trim();
    if (name === (user?.name || "")) return clear("name");
    // The server ignores an empty name, so saying «saved» for one would be a lie.
    if (!name) return fail("name", "اكتب اسمك");
    if (name.length > 80) return fail("name", "الاسم طويل جداً");
    void optimisticUpdate("name", { name });
  };

  const saveUsername = () => {
    const username = localUsername.trim().replace(/^@/, "").toLowerCase();
    if (username === (user?.username || "")) return clear("username");
    if (!USERNAME_PATTERN.test(username)) {
      return fail("username", "المعرّف يجب أن يكون 3-20 حرفاً إنجليزياً أو رقماً");
    }
    setLocalUsername(username);
    void optimisticUpdate("username", { username });
  };

  const applyTheme = (id: string) => {
    const pack = THEME_PACKS.find((p) => p.id === id);
    if (!pack) return;
    writeCookie(THEME_COOKIE, pack.id);
    document.documentElement.dataset["theme"] = pack.id;
    document.documentElement.classList.toggle("dark", pack.dark);
    document.documentElement.style.colorScheme = pack.dark ? "dark" : "light";
    void optimisticUpdate("theme", { settings: { theme: id } });
  };

  const copyMemberNo = async () => {
    if (!user?.memberNo) return;
    try {
      await navigator.clipboard.writeText(user.memberNo);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // A browser that refuses the clipboard still shows the number to copy by hand.
    }
  };

  const signOut = () => {
    /*
      A code account has no email or phone to come back with: its code is the
      only way in. One question before it leaves.
    */
    if (
      user?.provider === "code" &&
      !window.confirm(
        t("تأكد أنك حفظت كود الدخول — بدونه لن تستطيع الدخول مرة أخرى. هل تريد الخروج؟"),
      )
    ) {
      return;
    }
    playSound("turn_off", 0.6);
    logout.mutate();
  };

  const subtitle = user?.username ? `@${user.username}` : user?.phone || "";
  const activeCustom = (store?.musicList ?? []).filter((m: { active?: boolean }) => m.active);
  const tracks: { id: string; title: string }[] =
    activeCustom.length > 0 ? activeCustom : getDefaultRadioTracks();

  return (
    <div className="mx-auto flex max-w-2xl flex-col px-4 pb-28 pt-5 sm:px-6">
      {/* Who is signed in */}
      <header className="mb-3 flex items-center gap-4 rounded-3xl border border-border bg-card p-4">
        <div className="relative shrink-0">
          <div className="size-20 overflow-hidden rounded-full bg-muted">
            {user?.avatar ? (
              <img src={user.avatar} alt="" className="size-full object-cover" />
            ) : (
              <div className="flex size-full items-center justify-center">
                <User className="size-9 text-muted-foreground" aria-hidden />
              </div>
            )}
          </div>
          {/* A visible button: the old one only appeared on hover, which a phone never has. */}
          <label
            className="absolute -bottom-1 -end-1 flex size-11 cursor-pointer items-center justify-center rounded-full border-4 border-[var(--page)] bg-foreground text-background focus-within:ring-2 focus-within:ring-ring"
            title={t("تغيير الصورة")}
          >
            {avatarBusy ? (
              <Loader2 className="size-4 animate-spin" aria-hidden />
            ) : (
              <Camera className="size-4" aria-hidden />
            )}
            <span className="sr-only">{t("تغيير الصورة")}</span>
            <input
              type="file"
              className="sr-only"
              accept="image/*"
              onChange={handleUpdateAvatar}
              disabled={avatarBusy}
            />
          </label>
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-xl font-black text-foreground">
            {user?.name || user?.username || t("مستخدم بنانا")}
          </h1>
          {subtitle && (
            <p className="truncate text-[13px] text-muted-foreground">
              <span dir="ltr">{subtitle}</span>
            </p>
          )}
          {states["avatar"]?.state === "failed" ? (
            <SaveNote state="failed" error={states["avatar"]?.error} />
          ) : (
            user?.memberNo && (
              <button
                type="button"
                onClick={() => void copyMemberNo()}
                className="-ms-1 mt-1 inline-flex min-h-9 items-center gap-1.5 rounded-full bg-amber-500/12 px-3 text-[12px] font-bold text-amber-700 dark:text-amber-300"
                aria-label={`${t("نسخ رقم العضوية")} ${user.memberNo}`}
              >
                {t("رقم العضوية")}: <span dir="ltr">{user.memberNo}</span>
                {copied ? (
                  <Check className="size-3.5" aria-hidden />
                ) : (
                  <Copy className="size-3.5" aria-hidden />
                )}
              </button>
            )
          )}
          <span role="status" className="sr-only">
            {copied ? t("تم النسخ") : ""}
          </span>
        </div>
      </header>

      <SectionNav active={activeSection} skip={notificationsEmpty ? ["notifications"] : []} />

      <div className="mt-3 space-y-7">
        <SettingsSection id="account" title={t("الحساب")} icon={<User className="size-4" />}>
          <div className="space-y-4 p-2.5">
            <Field
              id="settings-name"
              label={t("الاسم الكامل")}
              icon={<User className="size-3.5" />}
              note={<SaveNote {...states["name"]} />}
            >
              <input
                id="settings-name"
                type="text"
                value={localName}
                maxLength={80}
                autoComplete="name"
                onChange={(e) => setLocalName(e.target.value)}
                onBlur={saveName}
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                aria-invalid={states["name"]?.state === "failed" || undefined}
                className={FIELD}
                placeholder={t("ادخل اسمك")}
              />
            </Field>

            <Field
              id="settings-username"
              label={t("اسم المستخدم")}
              icon={<AtSign className="size-3.5" />}
              note={<SaveNote {...states["username"]} />}
            >
              <input
                id="settings-username"
                type="text"
                dir="ltr"
                value={localUsername}
                maxLength={21}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                onChange={(e) => setLocalUsername(e.target.value)}
                onBlur={saveUsername}
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                aria-invalid={states["username"]?.state === "failed" || undefined}
                className={FIELD}
                placeholder="banan_player"
              />
            </Field>

            <div className="grid grid-cols-1 gap-4 min-[420px]:grid-cols-2">
              <Field
                id="settings-birthdate"
                label={t("تاريخ الميلاد")}
                icon={<Calendar className="size-3.5" />}
                note={<SaveNote {...states["birthDate"]} />}
              >
                <input
                  id="settings-birthdate"
                  type="date"
                  value={localBirthDate}
                  max={new Date().toISOString().slice(0, 10)}
                  onChange={(e) => setLocalBirthDate(e.target.value)}
                  onBlur={() => {
                    if (localBirthDate === (user?.birthDate || "")) return;
                    void optimisticUpdate("birthDate", { birthDate: localBirthDate });
                  }}
                  className={FIELD}
                />
              </Field>
              <Field
                id="settings-friend"
                label={t("رمز الصديق في Nintendo")}
                icon={<Gamepad2 className="size-3.5" />}
                note={<SaveNote {...states["friendId"]} />}
              >
                <input
                  id="settings-friend"
                  type="text"
                  dir="ltr"
                  value={localFriendId}
                  maxLength={32}
                  autoCapitalize="characters"
                  spellCheck={false}
                  onChange={(e) => setLocalFriendId(e.target.value)}
                  onBlur={() => {
                    const friendId = localFriendId.trim();
                    if (friendId === (user?.friendId || "")) return;
                    void optimisticUpdate("friendId", { friendId });
                  }}
                  onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                  className={FIELD}
                  placeholder="SW-1234-5678-9012"
                />
              </Field>
            </div>
          </div>
        </SettingsSection>

        <SettingsSection
          id="security"
          title={t("الأمان وتسجيل الدخول")}
          icon={<ShieldCheck className="size-4" />}
        >
          <SecurityRows />
        </SettingsSection>

        <NotificationsSection title={t("الإشعارات")} onEmpty={setNotificationsEmpty} />

        <SettingsSection
          id="appearance"
          title={t("المظهر")}
          icon={<Palette className="size-4" />}
          aside={<SaveNote {...(states["theme"] ?? states["liteMotion"])} />}
        >
          <div className="p-2.5">
            <p id="theme-label" className="mb-2 px-1 text-[13px] font-bold">
              {t("تنسيق الموقع")}
            </p>
            <div
              role="radiogroup"
              aria-labelledby="theme-label"
              className="grid grid-cols-2 gap-2 min-[480px]:grid-cols-3"
            >
              {themes.map((pack) => {
                const selected = pack.id === activeTheme;
                return (
                  <button
                    key={pack.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => !selected && applyTheme(pack.id)}
                    className={`flex min-h-14 items-center gap-2.5 rounded-2xl px-3 py-2 text-start transition-colors ${
                      selected
                        ? "bg-card shadow-sm ring-2 ring-primary"
                        : "bg-muted/60 hover:bg-muted"
                    }`}
                  >
                    <span
                      aria-hidden
                      className="relative size-8 shrink-0 overflow-hidden rounded-full border border-border/70"
                      style={{ background: pack.swatch[0] }}
                    >
                      <span
                        className="absolute inset-x-0 bottom-0 h-1/2"
                        style={{ background: pack.swatch[1] }}
                      />
                      <span
                        className="absolute end-1 top-1 size-2.5 rounded-full"
                        style={{ background: pack.swatch[2] }}
                      />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-bold leading-tight">
                        {t(pack.name)}
                      </span>
                      <span className="block text-[11px] text-muted-foreground">
                        {pack.dark ? t("داكن") : t("فاتح")}
                      </span>
                    </span>
                    {selected && <Check className="size-4 shrink-0 text-primary" aria-hidden />}
                  </button>
                );
              })}
            </div>
          </div>
          <RowDivider />
          <ToggleRow
            icon={
              <RowIcon tone={liteMotion ? "amber" : "muted"}>
                <Zap className="size-5" />
              </RowIcon>
            }
            title={t("حركة مخففة")}
            detail={t("تقليل التأثيرات البصرية")}
            checked={liteMotion}
            onPress={() => playSound(liteMotion ? "turn_off" : "turn_on", 0.8, true)}
            onChange={(next) => {
              setLiteMotion(next);
              void optimisticUpdate("liteMotion", { settings: { liteMotion: next } });
            }}
          />
        </SettingsSection>

        <SettingsSection
          id="sound"
          title={t("الصوت والموسيقى")}
          icon={<Volume2 className="size-4" />}
          aside={<SaveNote {...states["musicTrack"]} />}
        >
          <ToggleRow
            icon={
              <RowIcon tone={soundEnabled ? "blue" : "muted"}>
                {soundEnabled ? <Volume2 className="size-5" /> : <VolumeX className="size-5" />}
              </RowIcon>
            }
            title={t("تشغيل الأصوات")}
            detail={t("أصوات الأزرار والتفاعلات")}
            checked={soundEnabled}
            onPress={() => playSound(soundEnabled ? "turn_off" : "turn_on", 0.8, true)}
            onChange={setSoundEnabled}
          />
          <RowDivider />
          <ToggleRow
            icon={
              <RowIcon tone={musicEnabled ? "purple" : "muted"}>
                <Music className="size-5" />
              </RowIcon>
            }
            title={t("تشغيل الموسيقى")}
            detail={t("موسيقى الخلفية")}
            checked={musicEnabled}
            onPress={() => playSound(musicEnabled ? "turn_off" : "turn_on", 0.8, true)}
            onChange={setMusicEnabled}
          >
            {musicEnabled && (
              <div className="px-3 pb-3">
                <Select
                  value={musicTrack || tracks[0]?.id}
                  onValueChange={(val) => {
                    setMusicTrack(val);
                    void optimisticUpdate("musicTrack", { settings: { musicTrack: val } });
                  }}
                >
                  <SelectTrigger
                    aria-label={t("اختر الموسيقى")}
                    className="h-11 w-full rounded-2xl border-none bg-muted/60 px-4 text-[13px]"
                  >
                    <SelectValue placeholder={t("اختر الموسيقى")} />
                  </SelectTrigger>
                  <SelectContent className="max-h-60">
                    {tracks.map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.title}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
          </ToggleRow>
        </SettingsSection>

        <SettingsSection
          id="wallet"
          title={t("المحفظة والطلبات")}
          icon={<Wallet className="size-4" />}
          aside={<SaveNote {...states["currency"]} />}
        >
          <ActionRow
            icon={
              <RowIcon tone="blue">
                <Coins className="size-5" />
              </RowIcon>
            }
            title={t("المحفظة")}
            detail={`${t("الرصيد الحقيقي")}: ${user?.walletBalance || 0} $`}
            onClick={() => {
              playSound("hover_s", 0.5);
              void navigate({ to: "/wallet" as any });
            }}
          />
          <RowDivider />
          <ActionRow
            icon={
              <RowIcon tone="green">
                <Gamepad2 className="size-5" />
              </RowIcon>
            }
            title={t("ألعابي")}
            detail={t("كل ما اشتريته، وبيانات حساباتك بضغطة واحدة")}
            onClick={() => void navigate({ to: "/library" })}
          />
          <RowDivider />
          <ActionRow
            icon={
              <RowIcon>
                <History className="size-5" />
              </RowIcon>
            }
            title={t("سجل الطلبات")}
            onClick={() => void navigate({ to: "/orders" })}
          />
          <RowDivider />
          <ActionRow
            icon={
              <RowIcon tone="green">
                <Gift className="size-5" />
              </RowIcon>
            }
            title={t("دعوة صديق")}
            detail={t("اربح رصيداً عن كل صديق يكمل أول عملية شراء")}
            onClick={() => {
              playSound("hover_s", 0.5);
              void navigate({ to: "/refer" as any });
            }}
          />
          <RowDivider />
          <div className="flex min-h-14 items-center gap-3 px-3 py-2.5">
            <RowIcon tone="amber">
              <Coins className="size-5" />
            </RowIcon>
            <span id="currency-label" className="min-w-0 flex-1 text-[15px] font-bold">
              {t("العملة")}
            </span>
            <Select
              value={currentCurrency}
              onValueChange={(val) => {
                setCurrency(val);
                void optimisticUpdate("currency", { settings: { currency: val } });
              }}
            >
              <SelectTrigger
                aria-labelledby="currency-label"
                className="h-11 w-40 shrink-0 rounded-2xl border-none bg-muted/60 px-3 text-[13px]"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="USD">USD ($) - {t("دولار أمريكي")}</SelectItem>
                <SelectItem value="IQD">
                  IQD ({t("د.ع")}) - {t("دينار عراقي")}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
        </SettingsSection>

        <SettingsSection
          id="contact"
          title={t("تواصل معنا")}
          icon={<MessageCircle className="size-4" />}
        >
          <ContactForm />
        </SettingsSection>

        <button
          type="button"
          onClick={signOut}
          disabled={logout.isPending}
          className="flex h-14 w-full items-center justify-center gap-2 rounded-3xl border border-red-500/30 bg-card text-[15px] font-bold text-red-600 disabled:opacity-60 dark:text-red-400"
        >
          {logout.isPending ? (
            <Loader2 className="size-5 animate-spin" aria-hidden />
          ) : (
            <LogOut className="size-5" aria-hidden />
          )}
          {t("تسجيل الخروج")}
        </button>
      </div>
    </div>
  );
}

const FIELD =
  "h-12 w-full rounded-2xl bg-muted/60 px-4 text-start text-[15px] text-foreground outline-none transition-shadow placeholder:text-muted-foreground/70 focus:ring-2 focus:ring-ring aria-[invalid=true]:ring-2 aria-[invalid=true]:ring-red-500/60";

/** A labelled input with its save note on the label's line. */
function Field({
  id,
  label,
  icon,
  note,
  children,
}: {
  id: string;
  label: string;
  icon?: ReactNode;
  note?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex min-h-5 items-center justify-between gap-2 px-1">
        <label
          htmlFor={id}
          className="flex items-center gap-1.5 text-[13px] font-bold text-muted-foreground"
        >
          {icon}
          {label}
        </label>
        {note}
      </div>
      {children}
    </div>
  );
}

/**
 * The chips that jump between sections: sticky under the header, sideways
 * scrolling on a narrow phone, the section in view raised (the shop's
 * segmented control).
 */
function SectionNav({ active, skip }: { active: SectionId; skip: SectionId[] }) {
  const { t } = useI18n();
  const rail = useRef<HTMLDivElement>(null);

  // Keep the raised chip in view as the page scrolls past sections.
  useEffect(() => {
    const strip = rail.current;
    const chip = strip?.querySelector<HTMLElement>(`[data-section="${active}"]`);
    if (!strip || !chip) return;
    const left = chip.offsetLeft - (strip.clientWidth - chip.offsetWidth) / 2;
    strip.scrollTo({ left, behavior: "smooth" });
  }, [active]);

  return (
    <nav
      aria-label={t("أقسام الإعدادات")}
      className="sticky top-[var(--header-h)] z-20 -mx-4 bg-[var(--page)]/90 px-4 py-2 backdrop-blur-md sm:-mx-6 sm:px-6"
    >
      <div
        ref={rail}
        className="flex gap-1 overflow-x-auto rounded-full bg-muted/70 p-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {SECTIONS.filter((section) => !skip.includes(section.id)).map((section) => (
          <a
            key={section.id}
            href={`#${section.id}`}
            data-section={section.id}
            aria-current={active === section.id ? "true" : undefined}
            onClick={(event) => {
              event.preventDefault();
              document
                .getElementById(section.id)
                ?.scrollIntoView({ behavior: "smooth", block: "start" });
              history.replaceState(history.state, "", `#${section.id}`);
            }}
            className={`flex h-10 shrink-0 items-center whitespace-nowrap rounded-full px-3.5 text-[13px] font-bold transition-colors ${
              active === section.id
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            {t(section.label)}
          </a>
        ))}
      </div>
    </nav>
  );
}

/**
 * Which section the reader is in: the last one whose top has passed a line a
 * third of the way down the screen. Measured on scroll, once per frame.
 */
function useActiveSection(): SectionId {
  const [active, setActive] = useState<SectionId>("account");
  useEffect(() => {
    let frame = 0;
    const measure = () => {
      frame = 0;
      const line = window.innerHeight * 0.33;
      let current: SectionId = "account";
      for (const { id } of SECTIONS) {
        const el = document.getElementById(id);
        if (el && el.offsetParent !== null && el.getBoundingClientRect().top <= line) current = id;
      }
      // At the very bottom the last short sections can never reach the line.
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) {
        current = "contact";
      }
      setActive(current);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);
  return active;
}

/**
 * «الإشعارات» holds the notifications panel, which is built elsewhere. While
 * it draws nothing the section — and its chip — stay hidden: a heading over
 * nothing is what DESIGN.md's «Empty means hidden» rules out.
 */
function NotificationsSection({
  title,
  onEmpty,
}: {
  title: string;
  onEmpty: (empty: boolean) => void;
}) {
  const holder = useRef<HTMLDivElement>(null);
  const [empty, setEmpty] = useState(false);
  useEffect(() => {
    const el = holder.current;
    if (!el) return;
    const check = () => {
      const nothing = el.childElementCount === 0;
      setEmpty(nothing);
      onEmpty(nothing);
    };
    check();
    const watcher = new MutationObserver(check);
    watcher.observe(el, { childList: true });
    return () => watcher.disconnect();
  }, [onEmpty]);
  return (
    <div hidden={empty}>
      <SettingsSection id="notifications" title={title} icon={<Bell className="size-4" />} bare>
        <div ref={holder}>
          <NotificationSettingsPanel />
        </div>
      </SettingsSection>
    </div>
  );
}
