import { checkAdminAccess } from "@/lib/admin-access.functions";
import { createFileRoute, redirect } from "@tanstack/react-router";

import GameImportPage from "@/components/admin/import/GameImportPage";

export const Route = createFileRoute("/admin/import")({
  /**
   * Server-side gate. Runs during SSR and before a client navigation resolves,
   * so a non-admin never receives the dashboard bundle at all — the client-side
   * `user.isAdmin` check below is now only a second line of defence.
   */
  beforeLoad: async () => {
    const { isAdmin, signedIn } = await checkAdminAccess();
    if (!isAdmin) {
      throw redirect({ to: signedIn ? "/" : "/auth" });
    }
  },
  component: GameImportPage,
});
