/*
  Not rendered anywhere: nothing imports or references `MessagesView` — it was an
  inline view in AdminDashboard.tsx that no section switch case reached.
  Moved here unchanged so it can be reviewed and then deleted; do not import it.
*/
import AdminInboxView from "@/components/admin/inbox/AdminInboxView";

export function MessagesView() {
  return <AdminInboxView />;
}
