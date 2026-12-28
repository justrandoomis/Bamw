import { createContext, useContext } from "react";
import type { SearchOffer } from "@/lib/search/offers";

/** Only mounted on a product page after a fresh public price/stock check. */
export const SearchOfferContext = createContext<SearchOffer | undefined>(undefined);
export const useSearchOffer = () => useContext(SearchOfferContext);
