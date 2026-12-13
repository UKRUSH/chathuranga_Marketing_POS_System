"use server";

import { authorizeAction } from "@/lib/auth/dal";
import { pickerProductByCode, searchPickerProducts, type PickerProduct } from "@/lib/data/inventory";

/** Product search for receipt / adjustment / damage line pickers. */
export async function searchInventoryProducts(q: string): Promise<PickerProduct[]> {
  const auth = await authorizeAction("inventory.view");
  if (!auth.ok || q.trim().length < 2) return [];
  return searchPickerProducts(q.slice(0, 80));
}

/** Exact barcode / SKU lookup for scanners. */
export async function findInventoryProduct(code: string): Promise<PickerProduct | null> {
  const auth = await authorizeAction("inventory.view");
  if (!auth.ok || !code.trim()) return null;
  return pickerProductByCode(code.slice(0, 80));
}
