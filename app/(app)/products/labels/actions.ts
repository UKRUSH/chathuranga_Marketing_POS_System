"use server";

import { authorizeAction } from "@/lib/auth/dal";
import { searchProductsForLabels, type LabelProduct } from "@/lib/data/products";

export async function searchLabelProducts(q: string): Promise<LabelProduct[]> {
  const auth = await authorizeAction("products.manage");
  if (!auth.ok || q.trim().length < 2) return [];
  return searchProductsForLabels(q.slice(0, 80));
}
