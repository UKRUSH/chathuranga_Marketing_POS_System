import type { NextRequest } from "next/server";
import { audit } from "@/lib/audit";
import { getCurrentUser } from "@/lib/auth/dal";
import { getReport, runReport } from "@/lib/reports";
import { toCsvText } from "@/lib/reports/export/csv";
import { toPdf } from "@/lib/reports/export/pdf";
import { toXlsx } from "@/lib/reports/export/xlsx";

const TYPES = {
  csv: "text/csv; charset=utf-8",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pdf: "application/pdf",
} as const;

/** Downloads a report as CSV, Excel or PDF — the same numbers as on screen, same filters. */
export async function GET(request: NextRequest, ctx: RouteContext<"/api/reports/[slug]">) {
  const user = await getCurrentUser();
  if (user?.outletOnly || !user || user.mustChangePassword) return new Response("Unauthorized", { status: 401 });
  const { slug } = await ctx.params;
  const def = getReport(slug);
  if (!def) return new Response("Not found", { status: 404 });

  const search = Object.fromEntries(request.nextUrl.searchParams.entries());
  const format = (search.format ?? "csv") as keyof typeof TYPES;
  if (!(format in TYPES)) return new Response("Unknown format", { status: 400 });
  const ran = await runReport(def, search, user);
  if (!ran) return new Response("Forbidden", { status: 403 });

  const body = format === "csv" ? Buffer.from(toCsvText(ran.result), "utf8") : format === "xlsx" ? toXlsx(ran.result) : await toPdf(ran.result);
  const period = def.snapshot ? new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Colombo" }).format(new Date()) : `${ran.params.from}_to_${ran.params.to}`;
  await audit({
    actor: { id: user.id, fullName: user.fullName, role: user.role },
    action: "report.export",
    entityType: "report",
    entityId: slug,
    summary: `Exported "${ran.result.title}" (${format.toUpperCase()}) — ${ran.result.subtitle}`,
  });
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": TYPES[format],
      "Content-Disposition": `attachment; filename="${slug}_${period}.${format}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
