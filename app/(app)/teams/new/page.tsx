import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { CardSkeleton } from "@/components/ui/skeleton";
import { authorize } from "@/lib/auth/dal";
import { teamFormOptions } from "@/lib/data/delivery";
import { saveTeam } from "../actions";
import { TeamForm } from "../team-form";

export const metadata: Metadata = { title: "New team" };

export default function NewTeamPage() {
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6">
      <Link href="/teams" className={buttonVariants({ variant: "ghost", size: "sm", className: "justify-self-start" })}>
        <ArrowLeft /> Teams
      </Link>
      <PageHeader title="New delivery team" description="A team has one leader, its members, a vehicle and the areas it covers. Each person can be in one team." />
      <Suspense fallback={<CardSkeleton className="min-h-96" />}>
        <NewTeam />
      </Suspense>
    </div>
  );
}

async function NewTeam() {
  const { allowed } = await authorize("delivery.manage");
  if (!allowed) return <AccessDenied />;
  const { employees, vehicles, areas } = await teamFormOptions(null);
  return (
    <TeamForm
      action={saveTeam.bind(null, null)}
      defaults={{ name: "", leaderId: "", vehicleId: "", notes: "", members: [], areaIds: [] }}
      employees={employees}
      vehicles={vehicles}
      areas={areas}
      submitLabel="Create team"
      cancelHref="/teams"
    />
  );
}
