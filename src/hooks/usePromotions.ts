import { useQuery } from "@tanstack/react-query";

import { api } from "@/lib/api";
import { DEFAULT_PROMOTIONS, normalizePromotions, type PromotionsData } from "@/lib/promotions";

/**
 * The shop's offer switches, as the cart and the home page preview them.
 *
 * Off until the answer arrives, and off if it never does: a cart that showed
 * a free game the checkout then charged for would be worse than one that
 * showed nothing and gave it anyway. The checkout decides from the server's
 * own copy either way.
 */
export function usePromotions(): PromotionsData {
  return usePromotionsState().promotions;
}

/**
 * The same, plus whether the first answer is in (or has failed once).
 *
 * The home hero waits on this — a few bytes — instead of the whole catalogue,
 * so its drawn slides no longer sit behind a skeleton until 3–4 MB of products
 * have arrived and been parsed.
 */
export function usePromotionsState(): { promotions: PromotionsData; settled: boolean } {
  const query = useQuery({
    queryKey: ["promotions"],
    queryFn: async () => normalizePromotions(await api.promotions()),
    staleTime: 15_000,
    refetchOnWindowFocus: true,
  });
  return {
    promotions: query.data ?? DEFAULT_PROMOTIONS,
    settled: !query.isPending || query.failureCount > 0,
  };
}
