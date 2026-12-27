import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/dal";
import { getDb, schema } from "@/lib/db";
import { audit } from "@/lib/audit";
import { outletReport, profitReport } from "@/lib/outlet-finance";
import { legacyOutletCosts } from "@/lib/outlets";
import { toPdf } from "@/lib/reports/export/pdf";

const day = z.union([z.string().date(), z.literal("")]).default("");
const query = z.object({ id:z.string().uuid(), from:day, to:day, type:z.enum(["finance","profit"]).default("finance") });

export async function GET(request: Request) {
  const user = await getCurrentUser();
  if (!user || user.mustChangePassword) return new Response("Unauthorized", {status:401});
  const parsed = query.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return new Response("Invalid outlet or dates", {status:400});
  const {id, from, to, type} = parsed.data;
  if (type==="profit" && (user.role!=="admin" || user.outletOnly || user.outletId)) return new Response("Forbidden", {status:403});
  if (from && to && from > to) return new Response("Invalid date range", {status:400});
  if (user.outletOnly ? user.outletId !== id : user.role !== "admin") return new Response("Forbidden", {status:403});

  const db = await getDb();
  const [outlet] = await db.select().from(schema.outlets).where(eq(schema.outlets.id,id));
  if (!outlet) return new Response("Outlet not found", {status:404});
  const e = schema.outletEvents;
  const events = await db.select().from(e).where(and(
    eq(e.outletId,id), inArray(e.kind,["sale","expense"]),
    from ? sql`${e.created} >= (${from}::date::timestamp at time zone 'Asia/Colombo')` : undefined,
    to ? sql`${e.created} < ((${to}::date + 1)::timestamp at time zone 'Asia/Colombo')` : undefined,
  )).orderBy(e.created,e.number);
  const report = type==="profit"
    ? profitReport(outlet.name,from,to,events,await legacyOutletCosts(db,events))
    : outletReport(outlet.name,from,to,events);
  const pdf = await toPdf(report);
  await audit({actor:user,action:"report.export",entityType:"outlet",entityId:id,summary:report.title+" · "+report.subtitle});
  return new Response(new Uint8Array(pdf), { headers:{
    "Content-Type":"application/pdf",
    "Content-Disposition":`attachment; filename="outlet-${type==="profit"?"net-profit-":""}${id.slice(0,8)}-${from || "start"}-${to || "latest"}.pdf"`,
    "Cache-Control":"private, no-store",
  }});
}
