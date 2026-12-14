import {
  Award,
  Coins,
  Dices,
  Gift,
  RefreshCw,
  ShoppingBag,
  Sliders,
  Ticket,
  TrendingUp,
} from "lucide-react";
import { useState } from "react";

import { formatPrice } from "@/lib/banana-price";

import { AdminPage, Count, formatCount, LinkList, Panel, Section, StatRow, StatTile, useBackToClose } from "./kit";
import { EconomyScreen } from "./bananas/EconomyScreen";
import { ListingsScreen } from "./bananas/ListingsScreen";
import { MarketScreen } from "./bananas/MarketScreen";
import { RedemptionsScreen } from "./bananas/RedemptionsScreen";
import { RewardsScreen } from "./bananas/RewardsScreen";
import { RouletteScreen } from "./bananas/RouletteScreen";
import { Bananas, useBananaData } from "./bananas/shared";
import { WalletsScreen } from "./bananas/WalletsScreen";
import { WheelScreen } from "./bananas/WheelScreen";

type BananaTab =
  | "home"
  | "rewards"
  | "redemptions"
  | "listings"
  | "settings"
  | "wallets"
  | "market"
  | "wheel"
  | "roulette";

/**
 * The banana economy: a hub, and one screen per job.
 *
 * It was eight tabs in a row that scrolled sideways on a phone, with every
 * tab's state living in one 3,200-line component. Now the first screen
 * answers the two questions an admin opens it with — what waits on me
 * (redemptions to fulfil) and where is the thing I want to change — and each
 * row opens its own screen with a back arrow (and the phone's back gesture).
 *
 * The money and banana logic did not move an inch: the same read every
 * fifteen seconds, the same writes with the same payloads, now kept in
 * `./bananas/*` beside the screen that sends them.
 */
export function BananaManagementView() {
  const [activeTab, setActiveTab] = useState<BananaTab>("home");
  const backHome = () => setActiveTab("home");
  /* A sub-screen is a level down: the phone's back gesture returns to the hub. */
  useBackToClose(activeTab !== "home", backHome);

  switch (activeTab) {
    case "redemptions":
      return <RedemptionsScreen onBack={backHome} />;
    case "rewards":
      return <RewardsScreen onBack={backHome} />;
    case "wallets":
      return <WalletsScreen onBack={backHome} />;
    case "listings":
      return <ListingsScreen onBack={backHome} />;
    case "market":
      return <MarketScreen onBack={backHome} />;
    case "settings":
      return <EconomyScreen onBack={backHome} />;
    case "wheel":
      return <WheelScreen onBack={backHome} />;
    case "roulette":
      return <RouletteScreen onBack={backHome} />;
    default:
      return <BananaHub open={setActiveTab} />;
  }
}

function BananaHub({ open }: { open: (tab: BananaTab) => void }) {
  const { data, isLoading, refetch, isRefetching } = useBananaData();
  const stats = data?.stats;
  const waiting = (data?.redemptions ?? []).filter((r: any) => r?.status === "processing").length;
  const rate = data?.settings?.rewardRatePerIqd ?? 6.8;
  const setActiveTab = open;

  return (
    <AdminPage
      title="اقتصاد الموز"
      subtitle={
        data ? (
          <>
            سعر الموزة الآن <span className="adm-num font-bold text-foreground">{formatPrice(data.livePrice ?? 0)}</span> د.ع
          </>
        ) : undefined
      }
      secondaryActions={[
        {
          label: isRefetching ? "جارٍ التحديث…" : "تحديث الأرقام",
          icon: RefreshCw,
          onSelect: () => void refetch(),
        },
      ]}
    >
      <div className="space-y-8">
        <StatRow>
          <StatTile
            label="استبدال ينتظرك"
            value={<Count value={waiting} />}
            tone={waiting ? "warning" : undefined}
            hint="طلبات قيد المعالجة"
            loading={isLoading}
            onClick={() => setActiveTab("redemptions")}
          />
          <StatTile
            label="الموز عند الأعضاء"
            value={<Count value={stats?.circulatingBananas ?? 0} compact />}
            hint={<>في {formatCount(stats?.userWalletsCount ?? 0)} محفظة</>}
            loading={isLoading}
          />
          <StatTile
            label="استبدالات منجزة"
            value={<Count value={stats?.totalRedemptionsCount ?? 0} />}
            hint={
              <>
                صُرفت <Bananas value={stats?.totalBananasRedeemed ?? 0} />
              </>
            }
            loading={isLoading}
          />
          <StatTile
            label="الكسب لكل 1,000 د.ع"
            value={<Bananas value={Math.round(rate * 1000)} />}
            hint={<span className="adm-num">{rate} لكل دينار</span>}
            loading={isLoading}
            onClick={() => setActiveTab("settings")}
          />
        </StatRow>

        <Section title="العمل اليومي">
          <Panel flush>
            <LinkList
              label="العمل اليومي"
              items={[
                {
                  icon: Award,
                  label: "طلبات الاستبدال",
                  hint: "تسليم الجوائز التي استبدلها الأعضاء",
                  value: waiting ? `${formatCount(waiting)} تنتظر` : formatCount(data?.redemptions?.length ?? 0),
                  warn: waiting > 0,
                  onClick: () => setActiveTab("redemptions"),
                },
                {
                  icon: Coins,
                  label: "أرصدة الأعضاء",
                  hint: "تعديل رصيد الموز أو منح تذاكر",
                  value: formatCount(data?.topUsers?.length ?? 0),
                  onClick: () => setActiveTab("wallets"),
                },
                {
                  icon: Gift,
                  label: "جوائز الاستبدال",
                  hint: "ما يستبدله العضو بموزه",
                  value: formatCount(data?.rewards?.length ?? 0),
                  onClick: () => setActiveTab("rewards"),
                },
                {
                  icon: ShoppingBag,
                  label: "عروض السوق",
                  hint: "عروض الأعضاء وإلغاؤها",
                  value: formatCount(stats?.activeListingsCount ?? 0),
                  onClick: () => setActiveTab("listings"),
                },
              ]}
            />
          </Panel>
        </Section>

        <Section title="الإعدادات">
          <Panel flush>
            <LinkList
              label="الإعدادات"
              items={[
                {
                  icon: Sliders,
                  label: "الكسب والمنحة",
                  hint: "كم موزة لكل دينار، منحة التسجيل",
                  onClick: () => setActiveTab("settings"),
                },
                {
                  icon: TrendingUp,
                  label: "محرك السوق والبوتات",
                  hint: "حدود السعر، العمولة، البيع المباشر",
                  value: formatCount(data?.bots?.length ?? 0),
                  onClick: () => setActiveTab("market"),
                },
                {
                  icon: Ticket,
                  label: "عجلة الحظ",
                  hint: "النسب وسعر التذكرة",
                  onClick: () => setActiveTab("wheel"),
                },
                {
                  icon: Dices,
                  label: "الروليت",
                  hint: "النسب الفعلية، شهرة الألعاب، التدقيق",
                  onClick: () => setActiveTab("roulette"),
                },
              ]}
            />
          </Panel>
        </Section>
      </div>
    </AdminPage>
  );
}
