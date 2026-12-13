import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { Alert } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { CardSkeleton } from "@/components/ui/skeleton";
import { authorize } from "@/lib/auth/dal";
import { getTeam, teamFormOptions } from "@/lib/data/delivery";
import { MEMBER_ROLES } from "@/lib/delivery-labels";
import { todayIso } from "@/lib/format";
import { saveTeam } from "../../actions";
import { TeamForm } from "../../team-form";

export const metadata: Metadata = { title: "Edit team" };

type Props = PageProps<"/teams/[id]/edit">;

export default function EditTeamPage({ params }: Props) {
  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6">
      <Link href="/teams" className={buttonVariants({ variant: "ghost", size: "sm", className: "justify-self-start" })}>
        <ArrowLeft /> Teams
      </Link>
      <Suspense fallback={<CardSkeleton className="min-h-96" />}>
        <EditTeam params={params} />
      </Suspense>
    </div>
  );
}

type MemberRole = (typeof MEMBER_ROLES)[number];

async function EditTeam({ params }: Pick<Props, "params">) {
  const { user, allowed } = await authorize("delivery.manage");
  if (!allowed) return <AccessDenied />;
  const { id } = await params;
  const data = await getTeam(id, user, todayIso());
  if (!data) notFound();
  const { team, members, areas } = data;
  if (!team.isActive) {
    return (
      <Alert variant="warning" title={`${team.name} is deactivated`}>
        Reactivate it from the team page before editing.
      </Alert>
    );
  }
  const options = await teamFormOptions(team.id);
  const leader = members.find((m) => m.role === "leader");
  return (
    <>
      <PageHeader title={`Edit ${team.name}`} />
      <TeamForm
        action={saveTeam.bind(null, team.id)}
        defaults={{
          name: team.name,
          leaderId: leader?.employeeId ?? "",
          vehicleId: team.vehicleId ?? "",
          notes: team.notes ?? "",
          members: members.filter((m) => m.role !== "leader").map((m) => ({ employeeId: m.employeeId, role: m.role as MemberRole })),
          areaIds: areas.map((a) => a.id),
        }}
        employees={options.employees}
        vehicles={options.vehicles}
        areas={options.areas}
        submitLabel="Save changes"
        cancelHref={`/teams/${team.id}`}
      />
    </>
  );
}
