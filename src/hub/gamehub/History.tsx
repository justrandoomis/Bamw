import { useState } from "react";
import {
  ChevronDown,
  CircleDot,
  Disc3,
  ExternalLink,
  Megaphone,
  Package,
  PlayCircle,
  Rocket,
  Wrench,
} from "lucide-react";
import { useHub } from "./hubContext";
import { Section } from "@/hub/ui/Section";
import { Panel } from "@/hub/ui/Panel";
import { Reveal } from "@/hub/ui/Bits";
import { useI18n } from "@/hub/i18n";
import { formatDate } from "@/hub/utils/format";
import { cn } from "@/hub/utils/cn";
import { safeHttpUrl } from "@/lib/content";

const EVENT_META: Record<string, { icon: typeof Rocket; key: string; accent?: boolean }> = {
  announcement: { icon: Megaphone, key: "timeline.announcement" },
  trailer: { icon: PlayCircle, key: "timeline.trailer" },
  demo: { icon: CircleDot, key: "timeline.demo" },
  release: { icon: Rocket, key: "timeline.release", accent: true },
  update: { icon: Wrench, key: "timeline.update" },
  dlc: { icon: Package, key: "timeline.dlcEvent" },
  expansion: { icon: Package, key: "timeline.expansion" },
};

const DEFAULT_EVENT_META: { icon: typeof Rocket; key: string; accent?: boolean } = {
  icon: Wrench,
  key: "timeline.update",
};

/** Visual timeline from announcement through post-launch content. */
export function TimelineSection() {
  const { t, intlLocale } = useI18n();
  const { game, videosById, openVideo } = useHub();
  const events = game.timeline ?? [];
  const [showAll, setShowAll] = useState(false);
  if (!events.length) return null;

  const sorted = [...events].sort((a, b) => {
    const timeA = a.date ? new Date(a.date).getTime() : 0;
    const timeB = b.date ? new Date(b.date).getTime() : 0;
    const validA = Number.isFinite(timeA) && timeA > 0;
    const validB = Number.isFinite(timeB) && timeB > 0;
    if (validA && validB) return timeB - timeA; // Newest first
    if (validA) return -1;
    if (validB) return 1;
    return 0;
  });

  const now = Date.now();
  const visible = showAll ? sorted : sorted.slice(0, 4);

  return (
    <Section id="timeline" title={t("timeline.title")} weight="support">
      <Reveal>
        <Panel className="p-5 sm:p-6">
          <ol className="relative">
            {visible.map((event, index) => {
              const meta = EVENT_META[event.kind] || DEFAULT_EVENT_META;
              const Icon = meta.icon;
              const eventTime = event.date ? new Date(event.date).getTime() : 0;
              const future = Number.isFinite(eventTime) && eventTime > now;
              const video = event.videoId ? videosById.get(event.videoId) : undefined;
              const linkUrl = safeHttpUrl(event.sourceUrl || event.url);
              // Imported updates and DLC also have dedicated sections. Keep the
              // timeline scannable when the very same copy is available there.
              const repeated =
                Boolean(event.detail) &&
                ((event.kind === "update" &&
                  game.patchNotes?.some(
                    (note) =>
                      note.version === event.version &&
                      note.added?.join(" ") === event.detail?.split(/\s*\n\s*/).join(" "),
                  )) ||
                  (event.kind === "dlc" &&
                    game.dlc?.some((pack) => pack.description === event.detail)));

              return (
                <li
                  key={`${event.id || event.title}-${index}`}
                  className="relative flex gap-4 pb-5 last:pb-0 before:absolute before:start-[15px] before:inset-y-1 before:w-px before:bg-border last:before:hidden"
                >
                  <span
                    className={cn(
                      "relative z-10 grid size-8 shrink-0 place-items-center rounded-full",
                      meta.accent ? "bg-nin text-primary-foreground" : "bg-muted text-foreground",
                    )}
                  >
                    <Icon className="size-4" aria-hidden />
                  </span>
                  <div className="min-w-0 flex-1 wrap-anywhere">
                    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                      <span className="text-xs font-bold text-muted-foreground">
                        {t(meta.key as never) || event.kind}
                      </span>
                      {event.date && (
                        <span className="text-xs tabular-nums muted">
                          {formatDate(event.date, intlLocale)}
                        </span>
                      )}
                      {event.version && !event.title.includes(event.version) && (
                        <span className="rounded bg-muted/70 px-1.5 py-0.5 text-[10px] font-mono font-bold text-nin-soft">
                          {event.version}
                        </span>
                      )}
                      {future && (
                        <span className="rounded-full bg-warn/12 px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-warn">
                          {t("series.upcoming")}
                        </span>
                      )}
                    </div>
                    <p dir="auto" className="mt-1 text-sm font-bold leading-relaxed">
                      {event.title}
                    </p>
                    {event.detail && !repeated && (
                      <p
                        dir="auto"
                        className="mt-1 whitespace-pre-line text-sm leading-relaxed text-muted-foreground"
                      >
                        {event.detail}
                      </p>
                    )}
                    {(video || linkUrl) && (
                      <div className="flex flex-wrap items-center gap-4">
                        {video && (
                          <button
                            type="button"
                            onClick={() => openVideo(video)}
                            className="inline-flex min-h-11 items-center gap-1.5 text-xs font-bold text-foreground hover:underline"
                          >
                            <PlayCircle className="h-3 w-3" />
                            {video.title}
                          </button>
                        )}
                        {linkUrl && (
                          <a
                            href={linkUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex min-h-11 items-center gap-1.5 text-xs font-bold text-foreground hover:underline"
                          >
                            <ExternalLink className="h-3 w-3" />
                            <span>{t("common.source")}</span>
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
          {sorted.length > 4 && (
            <button
              type="button"
              aria-expanded={showAll}
              onClick={() => setShowAll((value) => !value)}
              className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-lg text-sm font-bold hover:underline"
            >
              {showAll ? t("common.showLess") : `${t("common.viewAll")} (${sorted.length})`}
              <ChevronDown aria-hidden className={cn("size-4 text-nin", showAll && "rotate-180")} />
            </button>
          )}
        </Panel>
      </Reveal>
    </Section>
  );
}

/* -------------------------------------------------------------------------- */
/* Patch notes                                                                */
/* -------------------------------------------------------------------------- */

export function PatchNotesSection() {
  const { t, intlLocale } = useI18n();
  const { game } = useHub();
  const notes = game.patchNotes ?? [];
  const [expanded, setExpanded] = useState<number | null>(0);

  if (notes.length === 0) return null;

  const groups = [
    { key: "added", label: t("patches.added"), tone: "text-good" },
    { key: "fixed", label: t("patches.fixed"), tone: "text-foreground" },
    { key: "balance", label: t("patches.balance"), tone: "text-warn" },
    { key: "performance", label: t("patches.performance"), tone: "text-nin-soft" },
  ] as const;

  return (
    <Section id="patches" title={t("patches.title")} weight="support">
      <Reveal>
        <Panel className="divide-y divide-border/70 overflow-hidden">
          {notes.map((note, noteIdx) => {
            const open = expanded === noteIdx;
            const content = groups.filter(({ key }) => note[key]?.length);
            const link = safeHttpUrl(note.url);
            const summary = (
              <span className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1 wrap-anywhere">
                <bdi className="text-sm font-extrabold">{note.version || t("timeline.update")}</bdi>
                {note.date && (
                  <span className="text-xs text-muted-foreground">
                    {formatDate(note.date, intlLocale)}
                  </span>
                )}
              </span>
            );
            return (
              <div key={`${note.version}-${noteIdx}`}>
                {content.length > 0 || link ? (
                  <button
                    type="button"
                    onClick={() => setExpanded(open ? null : noteIdx)}
                    aria-expanded={open}
                    className="flex w-full items-center justify-between gap-4 px-5 py-4 text-start transition-colors hover:bg-muted/60"
                  >
                    {summary}
                    <ChevronDown
                      aria-hidden
                      className={cn("size-4 shrink-0", open && "rotate-180")}
                    />
                  </button>
                ) : (
                  <div className="px-5 py-4">{summary}</div>
                )}
                {open && (content.length > 0 || link) && (
                  <div
                    className={cn(
                      "grid gap-4 px-5 pb-5 wrap-anywhere",
                      content.length > 1 && "sm:grid-cols-2",
                    )}
                  >
                    {content.map((group) => {
                      const items = note[group.key];
                      if (!items || items.length === 0) return null;
                      return (
                        <div key={group.key}>
                          <p className={cn("mb-1.5 text-xs font-extrabold", group.tone)}>
                            {group.label}
                          </p>
                          <ul className="space-y-1 text-sm leading-relaxed text-foreground/85">
                            {items.map((item, itemIdx) => (
                              <li key={`${item}-${itemIdx}`} className="flex gap-2">
                                <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-foreground/25" />
                                <bdi>{item}</bdi>
                              </li>
                            ))}
                          </ul>
                        </div>
                      );
                    })}
                    {link && (
                      <a
                        target="_blank"
                        rel="noopener noreferrer"
                        href={link}
                        className="col-span-full inline-flex min-h-11 items-center gap-1.5 justify-self-start text-sm font-bold hover:underline"
                      >
                        <ExternalLink className="size-4" />
                        {t("common.source")}
                      </a>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </Panel>
      </Reveal>
    </Section>
  );
}

/* -------------------------------------------------------------------------- */
/* Soundtrack                                                                 */
/* -------------------------------------------------------------------------- */

export function SoundtrackSection() {
  const { t } = useI18n();
  const { game } = useHub();
  const ost = game.soundtrack;

  if (!ost || (!ost.composer && !ost.mainTheme && !ost.links?.length)) return null;

  return (
    <Section id="soundtrack" title={t("soundtrack.title")} weight="support">
      <Reveal>
        <Panel className="flex flex-wrap items-center gap-x-6 gap-y-4 p-5 wrap-anywhere sm:p-6">
          <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-muted/70">
            <Disc3 className="h-5 w-5 text-nin-soft" />
          </span>
          {ost.composer && (
            <span>
              <span className="block text-[10px] font-bold uppercase tracking-wider muted">
                {t("soundtrack.composer")}
              </span>
              <span className="text-sm font-extrabold">
                <bdi>{ost.composer}</bdi>
              </span>
            </span>
          )}
          {ost.mainTheme && (
            <span>
              <span className="block text-[10px] font-bold uppercase tracking-wider muted">
                {t("soundtrack.mainTheme")}
              </span>
              <span className="text-sm font-extrabold">
                <bdi>{ost.mainTheme.title}</bdi>
              </span>
            </span>
          )}
          {ost.trackCount != null && (
            <span className="text-xs muted">
              {t("soundtrack.tracks", { count: ost.trackCount })}
            </span>
          )}
          {ost.links && ost.links.length > 0 && (
            <span className="ms-auto flex flex-wrap gap-2">
              {ost.links.map((link, linkIdx) => (
                <a
                  key={`${link.url || link.label}-${linkIdx}`}
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-quiet min-h-11 max-w-full whitespace-normal px-3.5 text-xs"
                >
                  {link.label}
                  <ExternalLink className="h-3 w-3" />
                </a>
              ))}
            </span>
          )}
        </Panel>
      </Reveal>
    </Section>
  );
}
