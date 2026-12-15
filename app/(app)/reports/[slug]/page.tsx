import { Suspense } from "react";
import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, FileDown, FileSpreadsheet, FileText } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { ReportChart } from "@/components/report-chart";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { CardSkeleton, Skeleton } from "@/components/ui/skeleton";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { requireUser } from "@/lib/auth/dal";
import { addDaysIso, todayIso } from "@/lib/format";
import { getReport, runReport } from "@/lib/reports";
import { formatCell, isNumeric } from "@/lib/reports/format";
import type { FilterSpec, ReportParams, ReportTable } from "@/lib/reports/types";
import { cn } from "@/lib/utils";

type Props = PageProps<"/reports/[slug]">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  return { title: getReport(slug)?.title ?? "Report" };
}

export default function ReportPage({ params, searchParams }: Props) {
  return (
    <div className="grid grid-cols-1 gap-6">
      <Link href="/reports" className={buttonVariants({ variant: "ghost", size: "sm", className: "justify-self-start print:hidden" })}>
        <ArrowLeft /> Reports
      </Link>
      <Suspense
        fallback={
          <div className="grid grid-cols-1 gap-6">
            <Skeleton className="h-24 rounded-xl" />
            <CardSkeleton className="min-h-80" />
          </div>
        }
      >
        <Report params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

/** Same filters as on screen, so the download matches what you see. */
function queryString(p: ReportParams, extra: Record<string, string> = {}) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries({ from: p.from, to: p.to, group: p.group, team: p.team, category: p.category, area: p.area, vehicle: p.vehicle, stock: p.stock, days: p.days, ...extra })) if (v) q.set(k, v);
  return q.toString();
}

async function Report({ params, searchParams }: Props) {
  const user = await requireUser();
  const { slug } = await params;
  const def = getReport(slug);
  if (!def) notFound();
  const sp = await searchParams;
  const ran = await runReport(def, sp, user);
  if (!ran) return <AccessDenied message="This report isn't part of your role." />;
  const { params: p, filters, result } = ran;
  const exportHref = (format: string) => `/api/reports/${def.slug}?${queryString(p, { format })}`;
  const chartTable = result.chart ? result.tables[result.chart.table ?? 0] : null;

  return (
    <>
      <PageHeader
        eyebrow={`${def.section} report`}
        title={result.title}
        description={result.subtitle}
        actions={
          <div className="flex flex-wrap gap-2">
            <a href={exportHref("xlsx")} className={buttonVariants({ variant: "outline", size: "sm" })} download>
              <FileSpreadsheet /> Excel
            </a>
            <a href={exportHref("csv")} className={buttonVariants({ variant: "outline", size: "sm" })} download>
              <FileText /> CSV
            </a>
            <a href={exportHref("pdf")} className={buttonVariants({ size: "sm" })} download>
              <FileDown /> PDF
            </a>
          </div>
        }
      />

      <Filters slug={def.slug} filters={filters} params={p} snapshot={!!def.snapshot} />

      {result.figures && result.figures.length > 0 && (
        <div className={cn("grid grid-cols-2 gap-3", result.figures.length >= 4 ? "lg:grid-cols-4" : "lg:grid-cols-3")}>
          {result.figures.map((f) => (
            <Card key={f.label} className="animate-in">
              <CardContent className="grid gap-0.5 p-4">
                <span className="text-xs text-subtle">{f.label}</span>
                <span className="truncate text-lg font-extrabold tabular-nums" title={f.value}>
                  {f.value}
                </span>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {result.chart && chartTable && (
        <Card className="animate-in">
          <CardContent>
            <ReportChart chart={result.chart} rows={chartTable.rows} />
          </CardContent>
        </Card>
      )}

      {result.tables.map((t, i) => (
        <ReportTableCard key={i} table={t} />
      ))}

      {result.notes && result.notes.length > 0 && (
        <ul className="grid gap-1 text-xs text-subtle">
          {result.notes.map((n) => (
            <li key={n}>* {n}</li>
          ))}
        </ul>
      )}
    </>
  );
}

function ReportTableCard({ table }: { table: ReportTable }) {
  // Short labels (dates, periods, codes) stay on one line; long names may wrap.
  const firstKey = table.columns[0]?.key;
  const shortFirst = table.rows.every((r) => String(r[firstKey] ?? "").length <= 18);
  return (
    <Card className="animate-in overflow-hidden">
      {table.title && (
        <CardHeader className="pb-4 sm:pb-4">
          <CardTitle>{table.title}</CardTitle>
        </CardHeader>
      )}
      {table.rows.length === 0 ? (
        <p className="px-6 py-10 text-center text-sm text-subtle">{table.empty ?? "No data."}</p>
      ) : (
        <Table>
          <THead>
            <TR className="hover:bg-transparent">
              {table.columns.map((c) => (
                <TH key={c.key} className={isNumeric(c.format) ? "text-right" : undefined}>
                  {c.label}
                </TH>
              ))}
            </TR>
          </THead>
          <TBody>
            {table.rows.map((row, i) => (
              <TR key={i}>
                {table.columns.map((c, ci) => (
                  <TD
                    key={c.key}
                    className={cn(
                      "text-sm",
                      isNumeric(c.format) ? "text-right whitespace-nowrap tabular-nums" : ci === 0 ? "font-medium" : "text-subtle",
                      (c.format === "date" || (ci === 0 && shortFirst)) && "whitespace-nowrap",
                    )}
                  >
                    {formatCell(row[c.key] ?? null, c.format)}
                  </TD>
                ))}
              </TR>
            ))}
            {table.totals && (
              <TR className="border-t-2 border-border bg-canvas/60 font-bold hover:bg-canvas/60">
                {table.columns.map((c) => (
                  <TD key={c.key} className={cn("text-sm", isNumeric(c.format) && "text-right whitespace-nowrap tabular-nums")}>
                    {table.totals![c.key] == null ? "" : formatCell(table.totals![c.key] ?? null, c.format)}
                  </TD>
                ))}
              </TR>
            )}
          </TBody>
        </Table>
      )}
    </Card>
  );
}

function Filters({ slug, filters, params: p, snapshot }: { slug: string; filters: FilterSpec[]; params: ReportParams; snapshot: boolean }) {
  if (!filters.length) return null;
  const today = todayIso();
  const monthStart = `${today.slice(0, 7)}-01`;
  const lastMonthEnd = addDaysIso(monthStart, -1);
  const presets = [
    { label: "Today", from: today, to: today },
    { label: "7 days", from: addDaysIso(today, -6), to: today },
    { label: "30 days", from: addDaysIso(today, -29), to: today },
    { label: "This month", from: monthStart, to: today },
    { label: "Last month", from: `${lastMonthEnd.slice(0, 7)}-01`, to: lastMonthEnd },
    { label: "This year", from: `${today.slice(0, 4)}-01-01`, to: today },
  ];
  const hasRange = filters.some((f) => f.kind === "range");
  return (
    <Card className="animate-in print:hidden">
      <CardContent className="grid gap-3">
        {hasRange && !snapshot && (
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Quick date ranges">
            {presets.map((pr) => {
              const active = p.from === pr.from && p.to === pr.to;
              return (
                <Link
                  key={pr.label}
                  href={`/reports/${slug}?${queryString({ ...p, from: pr.from, to: pr.to })}`}
                  aria-current={active ? "true" : undefined}
                  className={cn(
                    "rep-preset inline-flex items-center rounded-md px-3 py-1.5 text-xs font-semibold",
                    active ? "bg-secondary text-secondary-foreground" : "border border-border bg-surface text-subtle hover:text-foreground",
                  )}
                >
                  {pr.label}
                </Link>
              );
            })}
          </div>
        )}
        <Form action={`/reports/${slug}`} className="flex flex-wrap items-end gap-3">
          {filters.map((f) =>
            f.kind === "range" ? (
              <div key="range" className="flex flex-wrap gap-3">
                <div className="grid gap-1.5">
                  <Label htmlFor="rfrom" className="text-xs">
                    From
                  </Label>
                  <Input id="rfrom" name="from" type="date" defaultValue={p.from} max={today} className="w-40" />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="rto" className="text-xs">
                    To
                  </Label>
                  <Input id="rto" name="to" type="date" defaultValue={p.to} max={today} className="w-40" />
                </div>
              </div>
            ) : f.kind === "select" ? (
              <div key={f.name} className="grid gap-1.5">
                <Label htmlFor={`r-${f.name}`} className="text-xs">
                  {f.label}
                </Label>
                <Select id={`r-${f.name}`} name={f.name} defaultValue={p[f.name]} className="min-w-44">
                  {f.options.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </Select>
              </div>
            ) : null,
          )}
          <Button type="submit" variant="secondary">
            Show
          </Button>
        </Form>
      </CardContent>
    </Card>
  );
}
