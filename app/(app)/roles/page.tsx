import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Check, Minus } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton, TableSkeleton } from "@/components/ui/skeleton";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { authorize } from "@/lib/auth/dal";
import { can, PERMISSION_GROUPS, ROLE_INFO, ROLES, type Permission } from "@/lib/auth/permissions";
import { roleCounts } from "@/lib/data/employees";
import { LIVE_PART } from "@/lib/navigation";

export const metadata: Metadata = { title: "Roles & Access" };

export default function RolesPage() {
  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Administration"
        title="Roles & access"
        description="The five roles from the project scope and exactly what each can do. Assign roles from an employee's page."
      />
      <Suspense
        fallback={
          <div className="grid gap-6">
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
              {ROLES.map((r) => (
                <Skeleton key={r} className="h-36 rounded-xl" />
              ))}
            </div>
            <TableSkeleton rows={10} />
          </div>
        }
      >
        <RolesContent />
      </Suspense>
    </div>
  );
}

async function RolesContent() {
  const { allowed } = await authorize("roles.view");
  if (!allowed) return <AccessDenied />;
  const counts = await roleCounts();

  return (
    <div className="grid gap-6">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {ROLES.map((role) => (
          <Card key={role} className="animate-in">
            <CardContent className="grid gap-3 p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-bold">{ROLE_INFO[role].label}</h2>
                <Badge variant={counts[role] > 0 ? "default" : "muted"}>
                  {counts[role]} {counts[role] === 1 ? "user" : "users"}
                </Badge>
              </div>
              <p className="text-xs leading-relaxed text-subtle">{ROLE_INFO[role].description}</p>
              <Link href={`/employees?access=${role}`} className="text-xs font-semibold text-primary hover:underline">
                See people with this role
              </Link>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="animate-in overflow-hidden">
        <CardHeader className="pb-4 sm:pb-4">
          <CardTitle>Permission matrix</CardTitle>
          <p className="text-sm text-subtle">
            Modules marked &ldquo;Part N&rdquo; are being delivered in that project part; their permissions are already set up.
          </p>
        </CardHeader>
        <Table>
          <THead>
            <TR className="hover:bg-transparent">
              <TH className="min-w-64">Permission</TH>
              {ROLES.map((r) => (
                <TH key={r} className="text-center">
                  {ROLE_INFO[r].label}
                </TH>
              ))}
            </TR>
          </THead>
          <TBody>
            {PERMISSION_GROUPS.map((group) => (
              <GroupRows key={group.group} group={group} />
            ))}
          </TBody>
        </Table>
      </Card>
    </div>
  );
}

function GroupRows({ group }: { group: (typeof PERMISSION_GROUPS)[number] }) {
  const live = group.part <= LIVE_PART;
  return (
    <>
      <TR className="bg-foreground/[0.03] hover:bg-foreground/[0.03]">
        <TD colSpan={ROLES.length + 1} className="py-2.5">
          <span className="flex items-center gap-2 text-xs font-bold tracking-wide uppercase">
            {group.group}
            {!live && <Badge variant="muted">Part {group.part}</Badge>}
          </span>
        </TD>
      </TR>
      {(Object.entries(group.permissions) as [Permission, string][]).map(([key, label]) => (
        <TR key={key}>
          <TD>
            <div className="grid">
              <span className="font-medium">{label}</span>
              <span className="font-mono text-[11px] text-subtle">{key}</span>
            </div>
          </TD>
          {ROLES.map((role) => (
            <TD key={role} className="text-center">
              {can(role, key) ? (
                <Check className="mx-auto size-4 text-success" aria-label="Allowed" />
              ) : (
                <Minus className="mx-auto size-4 text-subtle/40" aria-label="Not allowed" />
              )}
            </TD>
          ))}
        </TR>
      ))}
    </>
  );
}
