import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { getAdminThreads } from "@/lib/support.functions";
import type { Order } from "@/lib/types";

// The shell's badges and the inbox use identical lists. While the inbox is
// open the shell just observes its results, including optimistic changes.
export function useAdminInboxLists(mode: "dashboard" | "inbox" | "observe") {
  const enabled = mode !== "observe";
  const { data: threads, isLoading: isThreadsLoading } = useQuery({
    queryKey: ["admin-threads"],
    queryFn: ({ signal }) => getAdminThreads({ signal }),
    enabled,
    staleTime: 8_000,
    refetchInterval: mode === "inbox" ? 8_000 : 15_000,
  });
  const { data: orders } = useQuery({
    queryKey: ["admin-orders"],
    queryFn: async ({ signal }) => {
      const data = await api.fetch<{ orders: Order[] }>("/api/orders?all=1&inbox=1", { signal });
      return data.orders;
    },
    enabled,
    staleTime: 10_000,
    refetchInterval: 15_000,
  });
  return { threads, orders, isThreadsLoading };
}
