/**
 * The schema behind a store section.
 *
 * Kept apart from `productSection.ts` on purpose: that module is read by every
 * product card on the storefront, and reaching the registry from it pulled
 * every import schema (~55 KB) into the home page's JavaScript. Only the
 * product page and the admin editor need the schema itself.
 */

import { getSchema } from "./productImport/registry";
import type { ProductSchema } from "./productImport/types";
import { SECTION_SCHEMA_ID, type CategoryType } from "./productSection";

export function schemaForSection(type: CategoryType): ProductSchema | undefined {
  return getSchema(SECTION_SCHEMA_ID[type]);
}
