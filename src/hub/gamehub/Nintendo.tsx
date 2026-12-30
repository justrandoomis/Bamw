import { useState, type ReactNode } from "react";
import {
  Check,
  ExternalLink,
  Gauge,
  Globe,
  HardDrive,
  KeyRound,
  Monitor,
  Smartphone,
  Sparkles,
  Tablet,
  Wifi,
} from "lucide-react";
import {
  hasNintendoDetails,
  hasSwitch2Details,
  hasStorageDetails,
  hasMultiplayerDetails,
} from "./nintendoVisibility";
import { useHub } from "./hubContext";
import { Section } from "@/hub/ui/Section";
import { Panel } from "@/hub/ui/Panel";
import { Reveal } from "@/hub/ui/Bits";
import { BooleanFact } from "@/hub/ui/Fact";
import { PLATFORM_META } from "@/hub/ui/Icons";
import { useI18n } from "@/hub/i18n";
import { useCurrency } from "@/hub/context/CurrencyContext";
import { formatBytes, formatDate, formatMonthYear, formatRange } from "@/hub/utils/format";
import { catalogueLanguage } from "@/hub/utils/catalogueLabels";
import { cn } from "@/hub/utils/cn";
import type { Fact, Game, LanguageChannel, PerformanceProfile, PlayMode } from "@/hub/types";

const MODE_ICON = { tv: Monitor, tabletop: Tablet, handheld: Smartphone };
const PLAY_MODES: PlayMode[] = ["tv", "tabletop", "handheld"];
const CHANNELS: LanguageChannel[] = ["interface", "audio", "subtitles"];

type Field = [string, ReactNode];

/** Aligned labels and values, with a dedicated full line for long or mixed-direction text. */
function Facts({ rows, columns = false }: { rows: Field[]; columns?: boolean }) {
  const visible = rows.filter(([, value]) => value != null && value !== "");
  if (!visible.length) return null;
  return (
    <dl
      className={cn(
        "grid min-w-0 gap-x-7 text-sm",
        columns && visible.length > 1 && "grid-cols-[repeat(auto-fit,minmax(min(100%,20rem),1fr))]",
      )}
    >
      {visible.map(([label, value], index) => (
        <div
          key={`${label}-${index}`}
          className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b border-border/60 py-2.5 [overflow-wrap:anywhere]"
        >
          <dt className="text-[13px] font-semibold text-muted-foreground">{label}</dt>
          <dd className="min-w-0 max-w-full font-bold tabular-nums">
            <bdi>{value}</bdi>
          </dd>
        </div>
      ))}
    </dl>
  );
}

function useFactLabels() {
  const { t } = useI18n();
  const yesNo = (value?: boolean) =>
    value === undefined ? null : t(value ? "common.yes" : "common.no");
  function text<T>(fact?: Fact<T>, format?: (value: T) => string | null) {
    if (!fact) return null;
    if (fact.status === "unconfirmed") return t("common.notConfirmed");
    return format ? format(fact.value) : String(fact.value);
  }
  return { yesNo, text };
}

function DetailsBlock({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="grid min-w-0 items-start gap-2 py-4 first:pt-0 last:pb-0 sm:grid-cols-[minmax(8rem,24%)_1fr] sm:gap-5">
      <h3 className="text-sm font-bold text-muted-foreground">{title}</h3>
      <div className="min-w-0 text-sm leading-relaxed [overflow-wrap:anywhere]">{children}</div>
    </div>
  );
}

export function NintendoSection() {
  const { t } = useI18n();
  const { yesNo } = useFactLabels();
  const { formatConverted } = useCurrency();
  const { game } = useHub();
  if (!hasNintendoDetails(game)) return null;

  const nin = game.nintendo;
  const edition = nin?.switch2Edition;
  const upgrade = edition?.upgradePack;
  const online = nin?.switchOnline;
  const requirement = online?.requiredForOnlinePlay;
  const flags: Field[] = [
    [t("nintendo.offlineSupport"), yesNo(game.gameIsOffline ?? nin?.gameIsOffline)],
    [t("nintendo.onlineSupport"), yesNo(game.gameIsOnline ?? nin?.gameIsOnline)],
    [t("nintendo.regionLocked"), yesNo(game.gameLanguageLocked ?? nin?.gameLanguageLocked)],
  ];
  const labels = {
    motion: t("nintendo.motion"),
    "hd-rumble": t("nintendo.hdRumble"),
    touchscreen: t("nintendo.touchscreen"),
    gyro: t("nintendo.gyro"),
    amiibo: t("nintendo.amiibo"),
    "cloud-saves": t("nintendo.cloudSaves"),
    mouse: t("nintendo.mouse"),
    gamechat: t("nintendo.gamechat"),
  };
  const formats = {
    cartridge: t("nintendo.cartridge"),
    "game-key-card": t("nintendo.gameKeyCard"),
    digital: t("nintendo.digital"),
  };

  return (
    <Section id="nintendo" title={t("nintendo.title")} weight="primary">
      <Reveal>
        <Panel className="min-w-0 divide-y divide-border/70 p-4 sm:p-6">
          {nin && (nin.runsOn.length > 0 || nin.switch2Only) && (
            <DetailsBlock title={t("nintendo.runsOn")}>
              <div className="flex flex-wrap gap-3">
                {nin.runsOn.map((platform) => {
                  const { Icon, label } = PLATFORM_META[platform];
                  return (
                    <span
                      key={platform}
                      dir="ltr"
                      className="inline-flex items-center gap-2 font-extrabold"
                    >
                      <Icon className="size-5 text-nin" /> {label}
                    </span>
                  );
                })}
              </div>
              {nin.switch2Only && (
                <p className="mt-2 border-s-2 border-nin ps-3 text-sm font-semibold">
                  {t("nintendo.switch2OnlyNote")}
                </p>
              )}
            </DetailsBlock>
          )}
          {nin?.playModes?.length ? (
            <DetailsBlock title={t("nintendo.playModes")}>
              <ul className="flex flex-wrap gap-x-5 gap-y-3">
                {PLAY_MODES.filter((mode) => nin.playModes!.includes(mode)).map((mode) => {
                  const Icon = MODE_ICON[mode];
                  return (
                    <li key={mode} className="flex items-center gap-2 font-semibold">
                      <Icon className="size-4 text-muted-foreground" aria-hidden />
                      {t(`nintendo.${mode}`)}
                    </li>
                  );
                })}
              </ul>
            </DetailsBlock>
          ) : null}
          {nin?.formats?.length ? (
            <DetailsBlock title={t("nintendo.formats")}>
              <p className="font-bold">
                {nin.formats.map((format) => formats[format] ?? format).join(" · ")}
              </p>
            </DetailsBlock>
          ) : null}
          {edition?.available && (
            <DetailsBlock title={t("nintendo.switch2Edition")}>
              <p dir="auto" className="font-bold">
                {edition.name || t("common.yes")}
              </p>
              {upgrade?.available && (
                <p className="mt-1 flex flex-wrap items-baseline gap-2">
                  <bdi>{upgrade.name || t("nintendo.switch2Upgrade")}</bdi>
                  {upgrade.price && (
                    <strong className="num">{formatConverted(upgrade.price)}</strong>
                  )}
                </p>
              )}
            </DetailsBlock>
          )}
          {nin?.switch2Enhanced?.available && !hasSwitch2Details(game) && (
            <DetailsBlock title={t("nintendo.switch2Enhanced")}>
              <strong>{t("common.yes")}</strong>
            </DetailsBlock>
          )}
          {online && (requirement || online.requiredForCoreGame || online.note) && (
            <DetailsBlock title={t("nintendo.nso")}>
              {requirement && (
                <p className="flex items-center gap-2 font-semibold">
                  <Wifi className="size-4 shrink-0" aria-hidden />
                  {requirement.status === "unconfirmed"
                    ? t("common.notConfirmed")
                    : t(requirement.value ? "nintendo.nsoRequired" : "nintendo.nsoNotRequired")}
                </p>
              )}
              {online.requiredForCoreGame && (
                <Facts
                  rows={[
                    [t("nintendo.coreGame"), <BooleanFact fact={online.requiredForCoreGame} />],
                  ]}
                />
              )}
              {online.note && (
                <p dir="auto" className="mt-1 text-muted-foreground">
                  {online.note}
                </p>
              )}
            </DetailsBlock>
          )}
          {nin?.features?.length ? (
            <DetailsBlock title={t("nintendo.features")}>
              <ul className="flex flex-wrap gap-x-6 gap-y-2">
                {nin.features.map(({ id, supported, note }, index) => (
                  <li key={`${id}-${index}`}>
                    <span className="font-semibold">{labels[id] ?? id}</span>
                    <span className={cn("ms-2 font-bold", supported && "text-good")}>
                      {yesNo(supported)}
                    </span>
                    {note && (
                      <p dir="auto" className="text-xs text-muted-foreground">
                        {note}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </DetailsBlock>
          ) : null}
          {flags.some(([, value]) => value != null) && (
            <DetailsBlock title={t("nintendo.availabilityDetails")}>
              <Facts rows={flags} columns />
            </DetailsBlock>
          )}
          {nin?.notes && (
            <p
              dir="auto"
              className="pt-4 text-sm leading-relaxed whitespace-pre-line [overflow-wrap:anywhere] first:pt-0"
            >
              {nin.notes}
            </p>
          )}
        </Panel>
      </Reveal>
    </Section>
  );
}

export function Switch2Section() {
  const { t } = useI18n();
  const { game } = useHub();
  if (!hasSwitch2Details(game)) return null;
  return (
    <Section id="switch2" title={t("nintendo.switch2Enhanced")} weight="support">
      <Reveal>
        <Panel as="ul" className="divide-y divide-border/70 px-4 sm:px-6">
          {game.nintendo?.switch2Enhanced?.enhancements?.map((item, index) => (
            <li key={`${item.id}-${index}`} className="flex items-start gap-3 py-4">
              <Sparkles className="mt-1 size-4 shrink-0 text-nin" aria-hidden />
              <div className="min-w-0 text-sm leading-relaxed [overflow-wrap:anywhere]">
                <p dir="auto" className="font-bold">
                  {item.label}
                </p>
                {item.detail && (
                  <p dir="auto" className="mt-1 text-muted-foreground">
                    {item.detail}
                  </p>
                )}
              </div>
            </li>
          ))}
        </Panel>
      </Reveal>
    </Section>
  );
}

type Source = NonNullable<Game["dataSources"]>[number];

function sourceUrl(raw?: string) {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password
      ? url
      : null;
  } catch {
    return null;
  }
}

// Partial dates retain their recorded precision. A checked month is not a specific day.
function sourceDate(value: string | undefined, locale: string) {
  if (!value) return null;
  if (/^\d{4}$/.test(value)) return value;
  if (/^\d{4}-\d{2}$/.test(value)) return formatMonthYear(value, locale);
  const date = value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isFinite(Date.parse(date))) return null;
  return new Date(date).toISOString().slice(0, 10) === date ? formatDate(value, locale) : null;
}

function SourceItem({ source }: { source: Source }) {
  const { t, intlLocale } = useI18n();
  const url = sourceUrl(source.url);
  const domain = url?.hostname.replace(/^www\./, "");
  const label =
    !source.label || source.label === source.url ? (domain ?? source.label) : source.label;
  const updated = sourceDate(source.updatedAt, intlLocale);
  const body = (
    <>
      <Globe className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        <bdi className="font-bold">{label}</bdi>
        {(updated || (domain && domain !== label)) && (
          <span className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted-foreground">
            {domain && domain !== label && <bdi>{domain}</bdi>}
            {updated && (
              <time dateTime={source.updatedAt}>
                {t("common.updated")} {updated}
              </time>
            )}
          </span>
        )}
      </span>
    </>
  );
  const layout = "flex min-h-12 min-w-0 items-center gap-3 py-3 text-sm";
  return url ? (
    <a
      href={url.href}
      target="_blank"
      rel="noopener noreferrer"
      className={cn(
        layout,
        "rounded-lg hover:text-nin focus-visible:outline-2 focus-visible:outline-nin",
      )}
    >
      {body}
      <ExternalLink className="size-4 shrink-0 text-nin" aria-hidden />
    </a>
  ) : (
    <div className={layout}>{body}</div>
  );
}

export function SourcesSection() {
  const { t } = useI18n();
  const { game } = useHub();
  const sources = game.dataSources ?? [];
  if (!sources.length) return null;
  return (
    <Section id="sources" title={t("sources.title")} weight="support">
      <Reveal>
        <Panel
          as="ul"
          className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,22rem),1fr))] gap-x-6 px-4 sm:px-6"
        >
          {sources.map((source, i) => (
            <li
              key={`${source.url ?? source.label}-${i}`}
              className="min-w-0 border-b border-border/60"
            >
              <SourceItem source={source} />
            </li>
          ))}
        </Panel>
      </Reveal>
    </Section>
  );
}

function fps(value: string) {
  return /^\d+(?:\.\d+)?(?:\s*[-–]\s*\d+(?:\.\d+)?)?$/.test(String(value).trim())
    ? `${value} FPS`
    : value;
}

type Mode = NonNullable<PerformanceProfile["modes"]>[number];

function ModeReadings({ mode }: { mode: Mode }) {
  const { t } = useI18n();
  const { text } = useFactLabels();
  const label = mode.label || (mode.mode === "pc-preset" ? "PC" : t(`nintendo.${mode.mode}`));
  const Icon = mode.mode === "pc-preset" ? Monitor : MODE_ICON[mode.mode];
  // The import format can also alias the output resolution to resolution.
  const resolution =
    mode.outputResolution?.value === mode.resolution?.value ? undefined : mode.resolution;
  const readings: Field[] = [
    [t("performance.resolution"), text(resolution)],
    [t("performance.renderingResolution"), text(mode.renderingResolution)],
    [t("performance.outputResolution"), text(mode.outputResolution)],
    [t("performance.frameRate"), text(mode.frameRate, fps)],
    [t("performance.minimum"), text(mode.frameRateMin, fps)],
    [t("performance.maximum"), text(mode.frameRateMax, fps)],
    [t("performance.refreshRate"), text(mode.refreshRate)],
    [t("performance.hdr"), mode.hdr && <BooleanFact fact={mode.hdr} />],
    ["VRR", mode.vrr && <BooleanFact fact={mode.vrr} />],
  ];
  if (!mode.notes && mode.supported == null && !readings.some(([, value]) => value != null))
    return null;
  return (
    <div className="min-w-0">
      <h4 className="flex items-center gap-2 text-sm font-extrabold">
        <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <bdi>{label}</bdi>
        {mode.supported !== undefined && (
          <span className="ms-auto text-xs font-semibold text-muted-foreground">
            {t(mode.supported ? "common.yes" : "common.no")}
          </span>
        )}
      </h4>
      {mode.supported !== false && <Facts rows={readings} />}
      {mode.notes && (
        <p dir="auto" className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {mode.notes}
        </p>
      )}
    </div>
  );
}

function PerformanceCard({ profile }: { profile: PerformanceProfile }) {
  const { t, intlLocale } = useI18n();
  const { text, yesNo } = useFactLabels();
  const name = profile.deviceName || PLATFORM_META[profile.platform]?.label || profile.platform;
  const tested = sourceDate(profile.testedDate, intlLocale);
  const verified =
    profile.verificationStatus !== "unverified" ? sourceDate(profile.verifiedAt, intlLocale) : null;
  const notice =
    profile.informationStatus === "not_tested"
      ? t("performance.notTested")
      : profile.informationStatus === "not_published"
        ? t("performance.notPublished")
        : profile.verificationStatus === "unverified"
          ? t("common.notConfirmed")
          : undefined;
  const general: Field[] = [
    [t("performance.loading"), text(profile.loadingTime)],
    [
      t("performance.hdr"),
      profile.hdr && !profile.modes?.some((m) => m.hdr) ? <BooleanFact fact={profile.hdr} /> : null,
    ],
    [t("performance.upscaling"), profile.upscaling],
    [
      t("performance.rayTracing"),
      profile.rayTracing ? profile.rayTracingMode || t("common.yes") : yesNo(profile.rayTracing),
    ],
    [t("performance.gameVersion"), profile.gameVersion],
    [t("performance.patch"), profile.patchVersion],
    [t("performance.testedDate"), tested],
  ];
  const hasReadings =
    profile.modes?.length || profile.performanceModes?.length || general.some(([, v]) => v != null);

  return (
    <Panel className="flex min-w-0 flex-col gap-4 p-4 [overflow-wrap:anywhere] sm:p-5">
      <h3 className="flex items-center gap-2 text-base font-extrabold">
        <Gauge className="size-5 shrink-0 text-nin" aria-hidden />
        {profile.deviceSlug ? (
          <a
            href={`/hardware/${encodeURIComponent(profile.deviceSlug)}`}
            className="underline decoration-border underline-offset-4 hover:text-nin"
          >
            <bdi>{name}</bdi>
          </a>
        ) : (
          <bdi>{name}</bdi>
        )}
        {profile.deviceModel && profile.deviceModel !== name && (
          <bdi className="text-xs font-medium text-muted-foreground">{profile.deviceModel}</bdi>
        )}
      </h3>
      {notice || profile.unavailableReason ? (
        <div className="border-s-2 border-border ps-3 text-sm leading-relaxed text-muted-foreground">
          {notice && <p className="font-semibold">{notice}</p>}
          {profile.unavailableReason && profile.unavailableReason !== notice && (
            <p dir="auto">{profile.unavailableReason}</p>
          )}
        </div>
      ) : !hasReadings && !profile.notes ? (
        <p className="text-sm text-muted-foreground">{t("performance.noData")}</p>
      ) : null}
      {!notice && (
        <>
          {profile.modes?.length ? (
            <div className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,14rem),1fr))] gap-5">
              {profile.modes.map((mode, index) => (
                <ModeReadings key={`${mode.mode}-${index}`} mode={mode} />
              ))}
            </div>
          ) : null}
          {profile.performanceModes?.length ? (
            <div className="space-y-3">
              <h4 className="text-sm font-bold">{t("performance.modes")}</h4>
              {profile.performanceModes.map((mode, index) => (
                <div key={`${mode.name}-${index}`} className="border-s-2 border-border ps-3">
                  <p dir="auto" className="text-sm font-bold">
                    {mode.name}
                  </p>
                  <Facts
                    rows={[
                      [
                        t("nintendo.handheld"),
                        [mode.handheldResolution, mode.handheldFps && fps(mode.handheldFps)]
                          .filter(Boolean)
                          .join(" · "),
                      ],
                      [
                        t("nintendo.tv"),
                        [mode.tvResolution, mode.tvFps && fps(mode.tvFps)]
                          .filter(Boolean)
                          .join(" · "),
                      ],
                      [t("performance.hdr"), yesNo(mode.hdr)],
                      ["VRR", yesNo(mode.vrr)],
                    ]}
                  />
                  {mode.notes && (
                    <p dir="auto" className="mt-2 text-sm text-muted-foreground">
                      {mode.notes}
                    </p>
                  )}
                </div>
              ))}
            </div>
          ) : null}
          <Facts rows={general} columns />
        </>
      )}
      {profile.notes && profile.notes !== profile.unavailableReason && (
        <p dir="auto" className="text-sm leading-relaxed text-muted-foreground">
          {profile.notes}
        </p>
      )}
      {(profile.sourceName || profile.sourceUrl || verified) && (
        <footer className="mt-auto text-xs text-muted-foreground">
          {verified && (
            <time dateTime={profile.verifiedAt}>
              {t("performance.lastVerified")} {verified}
            </time>
          )}
          {(profile.sourceName || profile.sourceUrl) && (
            <SourceItem
              source={{
                label: profile.sourceName || profile.sourceUrl || "",
                url: profile.sourceUrl,
              }}
            />
          )}
        </footer>
      )}
    </Panel>
  );
}

export function PerformanceSection() {
  const { t } = useI18n();
  const { game } = useHub();
  const profiles = game.performance ?? [];
  if (!profiles.length) return null;
  const comparison =
    profiles.length === 2 &&
    profiles.some((p) => p.platform === "switch") &&
    profiles.some((p) => p.platform === "switch2");
  return (
    <Section
      id="performance"
      title={t("performance.title")}
      subtitle={comparison ? t("nintendo.comparison") : undefined}
      weight="support"
    >
      <Reveal className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,23rem),1fr))] gap-4">
        {profiles.map((profile, index) => (
          <PerformanceCard
            key={`${profile.hardwareId || profile.deviceSlug || profile.platform}-${index}`}
            profile={profile}
          />
        ))}
      </Reveal>
    </Section>
  );
}

export function StorageSection() {
  const { t, intlLocale } = useI18n();
  const { game } = useHub();
  const { text } = useFactLabels();
  if (!hasStorageDetails(game)) return null;
  const storage = game.storage;
  const key = game.nintendo?.gameKeyCard;
  const physical = game.nintendo?.physicalRequiresDownload;
  const bytes = (value: number) => formatBytes(value, intlLocale);
  const sizes = [
    [t("storage.downloadSize"), text(storage?.downloadSizeBytes, bytes)],
    [t("storage.requiredSpace"), text(storage?.requiredSpaceBytes, bytes)],
    [t("storage.updateSize"), text(storage?.latestUpdateSizeBytes, bytes)],
    [t("storage.additionalDownload"), text(storage?.additionalDownloadBytes, bytes)],
  ].filter(([, size]) => size != null);

  return (
    <Section id="storage" title={t("storage.title")} weight="support">
      <Reveal>
        <Panel className="space-y-4 p-4 sm:p-6">
          {sizes.length > 0 && (
            <dl className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-4">
              {sizes.map(([label, size]) => (
                <div key={label} className="min-w-0 [overflow-wrap:anywhere]">
                  <dt className="text-xs font-semibold text-muted-foreground">{label}</dt>
                  <dd className="mt-1 text-lg font-extrabold tabular-nums">
                    <bdi>{size}</bdi>
                  </dd>
                </div>
              ))}
            </dl>
          )}
          <Facts
            rows={[
              [t("nintendo.gameKeyCard"), key && <BooleanFact fact={key} />],
              [t("storage.physicalNeedsDownload"), physical && <BooleanFact fact={physical} />],
            ]}
            columns
          />
          {key?.value && key.status !== "unconfirmed" && (
            <p className="flex items-start gap-2 text-sm leading-relaxed">
              <KeyRound className="mt-1 size-4 shrink-0 text-nin" aria-hidden />
              {t("nintendo.gameKeyCardNote")}
            </p>
          )}
          {storage?.microSdRecommended && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <HardDrive className="size-4 shrink-0" aria-hidden />
              {t("storage.microSd")}
            </p>
          )}
          {storage?.notes && (
            <p
              dir="auto"
              className="text-sm leading-relaxed whitespace-pre-line [overflow-wrap:anywhere]"
            >
              {storage.notes}
            </p>
          )}
        </Panel>
      </Reveal>
    </Section>
  );
}

export function MultiplayerSection() {
  const { t } = useI18n();
  const { yesNo } = useFactLabels();
  const { game } = useHub();
  const mp = game.multiplayer;
  if (!mp || !hasMultiplayerDetails(game)) return null;

  return (
    <Section id="multiplayer" title={t("multiplayer.title")} weight="support">
      <Reveal>
        <Panel className="space-y-3 p-4 sm:p-6">
          <Facts
            rows={[
              [t("multiplayer.players"), formatRange(mp.players)],
              [
                t("multiplayer.localPlayers"),
                formatRange(mp.localPlayers) ?? yesNo(mp.localMultiplayer),
              ],
              [
                t("multiplayer.onlinePlayers"),
                formatRange(mp.onlinePlayers) ?? yesNo(mp.onlineMultiplayer),
              ],
              [t("multiplayer.coop"), yesNo(mp.coop)],
              [t("multiplayer.competitive"), yesNo(mp.competitive)],
              [t("multiplayer.splitScreen"), yesNo(mp.splitScreen)],
              [t("multiplayer.sharedScreen"), yesNo(mp.sharedScreen)],
              [t("multiplayer.localWireless"), yesNo(mp.localWireless)],
            ]}
            columns
          />
          {mp.notes && (
            <p dir="auto" className="text-sm leading-relaxed [overflow-wrap:anywhere]">
              {mp.notes}
            </p>
          )}
        </Panel>
      </Reveal>
    </Section>
  );
}

export function LanguagesSection() {
  const { t, intlLocale } = useI18n();
  const { game } = useHub();
  const [filter, setFilter] = useState<LanguageChannel | "all">("all");
  const languages = game.languages ?? [];
  if (!languages.length) return null;

  function languageName(name: string, nativeName?: string) {
    const label = catalogueLanguage(name, intlLocale);
    return (
      <>
        <bdi>{label}</bdi>
        {nativeName && nativeName !== label && (
          <bdi className="ms-2 inline-block text-xs font-medium text-muted-foreground">
            {nativeName}
          </bdi>
        )}
      </>
    );
  }

  // Only show channels actually documented by the release's language list.
  const channels = CHANNELS.filter((id) => languages.some((lang) => lang.channels.includes(id)));
  if (!channels.length) {
    return (
      <Section id="languages" title={t("languages.title")} weight="support">
        <Reveal>
          <Panel
            as="ul"
            className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-x-4 gap-y-3 p-4 sm:p-6"
          >
            {languages.map(({ code, name, nativeName }, index) => (
              <li
                key={`${code || name}-${index}`}
                className="text-sm font-semibold [overflow-wrap:anywhere]"
              >
                {languageName(name, nativeName)}
              </li>
            ))}
          </Panel>
        </Reveal>
      </Section>
    );
  }
  const active = filter !== "all" && channels.includes(filter) ? filter : "all";
  const visible =
    active === "all" ? languages : languages.filter((lang) => lang.channels.includes(active));
  const options = [
    { id: "all" as const, label: t("common.all"), count: languages.length },
    ...channels.map((id) => ({
      id,
      label: t(`languages.${id}`),
      count: languages.filter((lang) => lang.channels.includes(id)).length,
    })),
  ];

  return (
    <Section
      id="languages"
      title={t("languages.title")}
      weight="support"
      action={
        channels.length > 1 && (
          <div role="group" aria-label={t("languages.filterBy")} className="flex flex-wrap gap-1">
            {options.map(({ id, label, count }) => (
              <button
                key={id}
                type="button"
                aria-pressed={id === active}
                onClick={() => setFilter(id)}
                className={cn(
                  "min-h-10 rounded-xl px-2 text-xs font-bold focus-visible:outline-2 focus-visible:outline-nin sm:px-3",
                  active === id
                    ? "bg-card shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
                <span className="ms-1.5 tabular-nums">{count}</span>
              </button>
            ))}
          </div>
        )
      }
    >
      <Reveal>
        <Panel className="px-3 py-1 sm:px-6">
          <table
            className="w-full table-fixed text-sm [overflow-wrap:anywhere]"
            aria-label={t("languages.title")}
          >
            <thead className="text-xs font-bold text-muted-foreground">
              <tr>
                <th scope="col" className="w-[38%] py-3 text-start">
                  {t("common.language")}
                </th>
                {channels.map((id) => (
                  <th key={id} scope="col" className="px-1 py-3 text-center">
                    {t(`languages.${id}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visible.map(({ code, name, nativeName, channels: supported }, index) => (
                <tr key={`${code || name}-${index}`} className="border-t border-border/60">
                  <th scope="row" className="py-2.5 pe-2 text-start font-semibold">
                    {languageName(name, nativeName)}
                  </th>
                  {channels.map((id) => (
                    <td key={id} className="py-2 text-center">
                      {supported.includes(id) ? (
                        <>
                          <Check className="mx-auto size-4 text-good" strokeWidth={3} aria-hidden />
                          <span className="sr-only">{t("common.yes")}</span>
                        </>
                      ) : (
                        <>
                          <span aria-hidden className="text-muted-foreground">
                            —
                          </span>
                          <span className="sr-only">{t("common.notAvailable")}</span>
                        </>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      </Reveal>
    </Section>
  );
}
