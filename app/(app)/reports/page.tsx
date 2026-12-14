import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, BarChart3, Boxes, Landmark, Truck } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { requireUser } from "@/lib/auth/dal";
import { isTeamScoped } from "@/lib/data/delivery";
import { reportsFor, SECTIONS } from "@/lib/reports";

export const metadata: Metadata = { title: "Reports" };

const ICONS = { Sales: BarChart3, Inventory: Boxes, Delivery: Truck, Financial: Landmark };

export default function ReportsPage() {
  return (
    <div className="grid grid-cols-1 gap-6">
      <PageHeader
        eyebrow="Sales & Money"
        title="Reports"
        description="Pick a report, choose the dates, and download it as Excel, CSV or PDF. Every report shows the same numbers on screen and in the download."
      />
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <Hub />
      </Suspense>
    </div>
  );
}

async function Hub() {
  const user = await requireUser();
  const reports = reportsFor(user);
  if (!reports.length) return <AccessDenied message="Reports aren't part of your role." />;
  return (
    <>
      {isTeamScoped(user) && <p className="text-sm text-subtle">You see your own team&apos;s figures.</p>}
      {SECTIONS.map(({ section, description }) => {
        const list = reports.filter((r) => r.section === section);
        if (!list.length) return null;
        const Icon = ICONS[section];
        return (
          <section key={section} className="grid gap-3" aria-labelledby={`sec-${section}`}>
            <div className="flex items-center gap-2">
              <span className="flex size-8 items-center justify-center rounded-lg bg-primary/12 text-primary">
                <Icon className="size-4" aria-hidden />
              </span>
              <div>
                <h2 id={`sec-${section}`} className="font-bold">
                  {section}
                </h2>
                <p className="text-xs text-subtle">{description}</p>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {list.map((r) => (
                <Card key={r.slug} className="animate-in relative transition-shadow hover:shadow-[var(--shadow-card)]">
                  <CardContent className="grid h-full content-start gap-1.5 p-5">
                    <Link href={`/reports/${r.slug}`} className="flex items-center justify-between gap-2 font-semibold after:absolute after:inset-0 hover:text-primary">
                      {r.title} <ArrowRight className="size-4 shrink-0 text-subtle" aria-hidden />
                    </Link>
                    <p className="text-sm text-subtle">{r.description}</p>
                  </CardContent>
                </Card>
              ))}
            </div>
          </section>
        );
      })}
    </>
  );
}
