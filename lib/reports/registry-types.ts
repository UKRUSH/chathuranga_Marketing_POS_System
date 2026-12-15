import "server-only";
import type { CurrentUser } from "@/lib/auth/dal";
import { isTeamScoped } from "@/lib/data/delivery";
import type { FilterSpec, ParamName, ReportParams, ReportResult, ReportSection } from "./types";

export type Option = { value: string; label: string };
export type FilterOptions = { teams: Option[]; categories: Option[]; areas: Option[]; vehicles: Option[] };

/** What a report run may depend on besides its params. Results are cached by these values, so
 * nothing user-specific belongs here — scope goes into the params (`scopedTeam`). */
export type RunContext = {
  /** " · Malabe Route · Malabe" — the chosen filters, appended to the date range. */
  subtitle: string;
  /** Cost prices and margins are only for people allowed to see them. */
  canSeeCost: boolean;
};

export type ReportDef = {
  slug: string;
  title: string;
  description: string;
  section: ReportSection;
  allowed: (user: CurrentUser) => boolean;
  /** No date range (a snapshot "as of now"). */
  snapshot?: boolean;
  defaults?: { days?: number; group?: string; stock?: string; daysParam?: string; status?: string };
  filters: (options: FilterOptions, user: CurrentUser) => FilterSpec[];
  run: (params: ReportParams & { scopedTeam: string | null }, ctx: RunContext) => Promise<ReportResult>;
};

export const groupByPeriod: FilterSpec = {
  kind: "select",
  name: "group",
  label: "Group by",
  options: [
    { value: "day", label: "Day" },
    { value: "week", label: "Week" },
    { value: "month", label: "Month" },
  ],
};

/** Team / area / category / vehicle pickers. Team Leaders don't get a team picker (they see their own team). */
export function scopeFilters(o: FilterOptions, user: CurrentUser, names: ("team" | "area" | "category" | "vehicle")[]): FilterSpec[] {
  const out: FilterSpec[] = [];
  for (const name of names) {
    if (name === "team" && !isTeamScoped(user)) out.push({ kind: "select", name: "team", label: "Team", options: [{ value: "", label: "All teams" }, ...o.teams] });
    if (name === "area") out.push({ kind: "select", name: "area", label: "Area", options: [{ value: "", label: "All areas" }, { value: "none", label: "No area" }, ...o.areas] });
    if (name === "category") out.push({ kind: "select", name: "category", label: "Category", options: [{ value: "", label: "All categories" }, ...o.categories] });
    if (name === "vehicle" && !isTeamScoped(user)) out.push({ kind: "select", name: "vehicle", label: "Vehicle", options: [{ value: "", label: "All vehicles" }, ...o.vehicles] });
  }
  return out;
}

/** " · Malabe Route · Beverages" for the filters that are set. */
export function filterSubtitle(p: ReportParams, o: FilterOptions): string {
  const parts: string[] = [];
  const find = (list: Option[], v: string) => list.find((x) => x.value === v)?.label;
  if (p.team) parts.push(find(o.teams, p.team) ?? "Your team");
  if (p.vehicle) parts.push(find(o.vehicles, p.vehicle) ?? "");
  if (p.area) parts.push(p.area === "none" ? "No area" : (find(o.areas, p.area) ?? ""));
  if (p.category) parts.push(find(o.categories, p.category) ?? "");
  return parts.filter(Boolean).map((x) => ` · ${x}`).join("");
}

export type { ParamName };
