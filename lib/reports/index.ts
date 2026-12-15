import "server-only";
import { asc, eq } from "drizzle-orm";
import type { CurrentUser } from "@/lib/auth/dal";
import { canSeeCost } from "@/lib/auth/permissions";
import * as cached from "@/lib/data/cached";
import { getDb, schema } from "@/lib/db";
import { readParams } from "./core";
import { DELIVERY_REPORTS } from "./delivery";
import { FINANCIAL_REPORTS, VEHICLE_REPORTS } from "./financial";
import { INVENTORY_REPORTS } from "./inventory";
import { filterSubtitle, type FilterOptions, type ReportDef } from "./registry-types";
import { SALES_REPORTS } from "./sales";
import type { ReportSection } from "./types";

/** Every report, in the order the hub lists them. */
export const REPORTS: ReportDef[] = [...SALES_REPORTS, ...VEHICLE_REPORTS, ...INVENTORY_REPORTS, ...DELIVERY_REPORTS, ...FINANCIAL_REPORTS];

export const SECTIONS: { section: ReportSection; description: string }[] = [
  { section: "Sales", description: "What was sold, where, by whom — from the vehicles and on delivered orders." },
  { section: "Inventory", description: "Stock levels and value, what moved, damaged and slow-moving stock." },
  { section: "Delivery", description: "How the teams deliver: success, timing, failures and order status." },
  { section: "Financial", description: "Money in and owed, refunds, cash hand-overs and profit (Admin)." },
];

export function reportsFor(user: CurrentUser) {
  return REPORTS.filter((r) => r.allowed(user));
}

export function getReport(slug: string) {
  return REPORTS.find((r) => r.slug === slug) ?? null;
}

/** Choices for the team / category / area / vehicle pickers. */
export async function filterOptions(): Promise<FilterOptions> {
  const db = await getDb();
  const [teams, categories, areas, vehicles] = await Promise.all([
    db.select({ value: schema.teams.id, label: schema.teams.name }).from(schema.teams).orderBy(asc(schema.teams.name)),
    db
      .select({ value: schema.categories.id, label: schema.categories.name, parentId: schema.categories.parentId })
      .from(schema.categories)
      .where(eq(schema.categories.isActive, true))
      .orderBy(asc(schema.categories.name)),
    db.select({ value: schema.areas.id, label: schema.areas.name }).from(schema.areas).orderBy(asc(schema.areas.name)),
    db.select({ value: schema.vehicles.id, label: schema.vehicles.registrationNo }).from(schema.vehicles).orderBy(asc(schema.vehicles.registrationNo)),
  ]);
  return { teams, categories: categories.map(({ value, label, parentId }) => ({ value, label: parentId ? `  ${label}` : label })), areas, vehicles };
}

/** Reads the URL, checks access, runs the report. Returns null when the user may not see it. */
export async function runReport(def: ReportDef, search: Record<string, string | string[] | undefined>, user: CurrentUser) {
  if (!def.allowed(user)) return null;
  // Cache-first: the filter choices and the result are shared by everyone with the same scope.
  const [params, options] = await Promise.all([readParams(search, user, def.defaults), cached.reportFilterOptions()]);
  const result = await cached.reportResult(def.slug, params, filterSubtitle(params, options), canSeeCost(user.role));
  if (!result) return null;
  return { params, options, filters: def.filters(options, user), result };
}
