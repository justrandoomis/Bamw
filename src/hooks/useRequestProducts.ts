import { useMemo } from "react";
import { useStoreData } from "@/hooks/useStoreData";
import { listedTitles, requestTitleKey } from "@/lib/request-game-match";
import { searchStorefront } from "@/lib/search/storefront";

type Row = Record<string, unknown>;
const empty: Row[] = [];

export function useRequestProducts(query: string) {
  const store = useStoreData();
  const products = (store.data?.products ?? empty) as Row[];
  const titles = useMemo(() => listedTitles(products), [products]);
  const exact = titles.get(requestTitleKey(query));
  const results = useMemo(() => {
    if (query.length < 2) return empty;
    if (exact?.length) return exact;
    return searchStorefront(products, query).matches.map((item) => item.product);
  }, [products, query, exact]);
  return { products, titles, exact, results, store };
}
