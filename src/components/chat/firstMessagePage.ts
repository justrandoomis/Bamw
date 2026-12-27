import { queryOptions, type QueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { Order, PublicUser } from "@/lib/types";

type Viewer = Pick<PublicUser, "id" | "isAdmin">;

// Share a single in-flight or just-finished tap request with the new screen.
// Role and member id are both significant because staff see additional data.
export function firstMessagePage(
  viewer: Viewer | null | undefined,
  threadId?: string,
  orderId?: string,
) {
  return queryOptions({
    queryKey: ["chat-first-page", viewer?.id, Boolean(viewer?.isAdmin), threadId, orderId],
    queryFn: ({ signal }) =>
      api.threadMessages(threadId, { orderId, limit: 20, pageOnly: true, signal }),
    retry: false,
    staleTime: 1_000,
    gcTime: 60_000,
  });
}

/** Start the request alongside navigation, including the lazy chat bundle. */
export function prepareOrderChat(client: QueryClient, order: Order) {
  const viewer = client.getQueryData<{ user: PublicUser | null }>(["me"])?.user;
  if (!viewer || viewer.id !== order.userId || !order.threadId) return;
  void client.prefetchQuery({
    ...firstMessagePage(viewer, order.threadId, order.id),
    staleTime: 5_000,
  });
}
