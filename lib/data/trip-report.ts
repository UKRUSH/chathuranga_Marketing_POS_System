import "server-only";
import { vehicleRouteOn } from "@/lib/data/fleet";
import { tripCrew, tripExpenses, tripProductSales } from "@/lib/data/trips";
import { dailyVehicleReport } from "@/lib/data/vehicle-stock";

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * One vehicle's trip on one day, worked out the same way as its daily trip report: crew, each
 * product loaded / sold / returned with what it earned, the delivery bills, the expenses and the net.
 */
export async function fullTripReport(vehicleId: string, date: string) {
  const [report, routes, productSales, crew, expenses] = await Promise.all([
    dailyVehicleReport(vehicleId, date),
    vehicleRouteOn(vehicleId, date),
    tripProductSales(vehicleId, date),
    tripCrew(vehicleId, date),
    tripExpenses(vehicleId, date),
  ]);
  if (!report) return null;
  const { vehicle, products, deliveries, discrepancies } = report;
  const moved = new Map(products.map((r) => [r.productId, r]));
  const ids = [...new Set([...products.map((r) => r.productId), ...productSales.keys()])];
  const productRows = ids
    .map((pid) => {
      const r = moved.get(pid);
      const sale = productSales.get(pid);
      const sold = sale?.quantity ?? 0;
      const value = sale?.value ?? 0;
      return {
        productId: pid,
        name: r?.name ?? sale!.name,
        sku: r?.sku ?? sale!.sku,
        unit: r?.unit ?? sale!.unit,
        loaded: r?.loaded ?? 0,
        sold,
        returned: r ? Math.round(-r.returned * 1000) / 1000 : 0,
        price: sold > 0 ? value / sold : (r?.sellingPrice ?? sale?.sellingPrice ?? 0),
        value,
      };
    })
    .filter((r) => r.loaded || r.sold || r.returned)
    .sort((a, b) => a.name.localeCompare(b.name));
  const deliveredValue = r2(deliveries.reduce((s, d) => s + d.billValue, 0));
  const completed = deliveries.filter((d) => d.status !== "failed").length;
  const paid = r2(deliveries.reduce((t, d) => t + d.collectedAmount, 0));
  const by = (c: "food" | "fuel" | "other") => r2(expenses.filter((e) => e.category === c).reduce((t, e) => t + e.amount, 0));
  const expenseTotal = r2(expenses.reduce((t, e) => t + e.amount, 0));
  const income = deliveredValue;
  return {
    vehicle,
    routes,
    crew,
    productRows,
    productTotal: r2(productRows.reduce((t, r) => t + r.value, 0)),
    deliveries,
    completed,
    failed: deliveries.length - completed,
    deliveredValue,
    paid,
    remaining: r2(deliveries.reduce((t, d) => t + (d.status === "failed" ? 0 : d.remaining), 0)),
    expenses,
    expenseBy: { fuel: by("fuel"), food: by("food"), other: by("other") },
    expenseTotal,
    income,
    net: r2(income - expenseTotal),
    shortValue: r2(discrepancies.filter((x) => x.discrepancy.quantity < 0).reduce((s, x) => s - x.discrepancy.value, 0)),
  };
}

export type FullTripReport = NonNullable<Awaited<ReturnType<typeof fullTripReport>>>;
