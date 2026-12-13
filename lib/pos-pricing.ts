/**
 * POS pricing rules, shared by the till (live feedback) and the server (the real check).
 *
 * - A line can be re-priced or discounted down to the product's lowest allowed price; with no
 *   lowest price set, it can't go below the selling price.
 * - The sale discount can't take the total below the sum of those floors.
 * - The discount % is measured against the list (selling) price, so lowering the unit price
 *   counts as a discount too and needs the same authorisation.
 */

export const round2 = (n: number) => Math.round(n * 100) / 100;

export type PricedLine = {
  quantity: number;
  unitPrice: number;
  discount: number;
  sellingPrice: number;
  minSellingPrice: number | null;
};

export function lineGross(l: Pick<PricedLine, "quantity" | "unitPrice">) {
  return round2(l.quantity * l.unitPrice);
}

export function lineTotal(l: Pick<PricedLine, "quantity" | "unitPrice" | "discount">) {
  return round2(lineGross(l) - l.discount);
}

export function lineFloor(l: Pick<PricedLine, "quantity" | "sellingPrice" | "minSellingPrice">) {
  return round2(l.quantity * (l.minSellingPrice ?? l.sellingPrice));
}

export function saleTotals(lines: PricedLine[], saleDiscount: number) {
  const subtotal = round2(lines.reduce((s, l) => s + lineGross(l), 0));
  const lineDiscountTotal = round2(lines.reduce((s, l) => s + l.discount, 0));
  const total = round2(subtotal - lineDiscountTotal - saleDiscount);
  const listTotal = round2(lines.reduce((s, l) => s + l.quantity * l.sellingPrice, 0));
  const floorTotal = round2(lines.reduce((s, l) => s + lineFloor(l), 0));
  const discountAmount = Math.max(0, round2(listTotal - total));
  const discountPercent = listTotal > 0 ? Math.round((discountAmount / listTotal) * 10000) / 100 : 0;
  return { subtotal, lineDiscountTotal, total, listTotal, floorTotal, discountAmount, discountPercent };
}

/** Default when no setting has been saved: reps may give up to 5% off without a team leader. */
export const DEFAULT_REP_DISCOUNT_LIMIT = 5;
