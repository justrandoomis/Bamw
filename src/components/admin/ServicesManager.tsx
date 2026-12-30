import { LifeBuoy } from "lucide-react";

import { EmptyState } from "./kit";
import ContentSettingsWrapper from "./services/ContentSettingsWrapper";
import DiscTradesAdminView from "./services/DiscTradesAdminView";
import ProductRequestsView from "./services/ProductRequestsView";
import TradeLibraryManager from "./services/TradeLibraryManager";

/** Routes the `services_*` tabs to their screens. */
export default function ServicesManager({ activeSubMenu }: { activeSubMenu: string }) {
  if (activeSubMenu === "services_requests") {
    return <ProductRequestsView />;
  }
  if (activeSubMenu === "services_disc_trades") {
    return <DiscTradesAdminView />;
  }
  if (activeSubMenu === "services_trade_library") {
    return <TradeLibraryManager />;
  }
  if (
    ["services_faq", "services_policy", "services_support", "services_guides"].includes(
      activeSubMenu,
    )
  ) {
    return <ContentSettingsWrapper key={activeSubMenu} type={activeSubMenu} />;
  }
  return (
    <EmptyState
      icon={LifeBuoy}
      title="اختر خدمة"
      description="اختر من القائمة: الطلبات، المقايضة، أو صفحات المساعدة."
    />
  );
}
