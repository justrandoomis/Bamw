import { sortNintendoGamesForHome } from "./nintendoListing";
import { isGameProduct } from "./productSection";
import { filterPurchasable } from "./purchasable";

export function homeGames(products: Record<string, unknown>[]) {
  return sortNintendoGamesForHome(filterPurchasable(products).filter(isGameProduct));
}
