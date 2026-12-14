import { Suspense, type CSSProperties } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { Check, History, KeyRound, Lock, Minus, PencilLine, Plus, ShieldCheck, SlidersHorizontal, Users } from "lucide-react";
import { AccessDenied } from "@/components/access-denied";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { Skeleton, TableSkeleton } from "@/components/ui/skeleton";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { authorize } from "@/lib/auth/dal";
import { ALL_PERMISSIONS, defaultPermissionsFor, EDITABLE_ROLES, PERMISSION_GROUPS, permissionsFor, ROLE_INFO, ROLES, type Permission, type Role } from "@/lib/auth/permissions";
import { getRolePermissionOverrides } from "@/lib/auth/role-permissions";
import { roleCounts } from "@/lib/data/employees";
import { firstParam } from "@/lib/data/search";
import { formatDateTime, formatRelative } from "@/lib/format";
import { LIVE_PART } from "@/lib/navigation";
import { requestTime } from "@/lib/now";
import { cn } from "@/lib/utils";
import { StockTiles, type StockTile } from "../transfers/stock-ui";
import { RoleEditor } from "./role-editor";

export const metadata: Metadata = { title: "Roles & Access" };

export default function RolesPage({ searchParams }: PageProps<"/roles">) {
  return (
    <div className="grid gap-6">
      <PageHeader
        eyebrow="Administration"
        title="Roles & access"
        description="The five roles and exactly what each can do. Assign a role from an employee's page; an administrator can change what the other roles may do here."
      />
      <Suspense
        fallback={
          <div className="grid gap-6">
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
              {ROLES.map((r) => (
                <Skeleton key={r} className="h-44 rounded-xl" />
              ))}
            </div>
            <TableSkeleton rows={10} />
          </div>
        }
      >
        <RolesContent searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

const isCustomized = (role: Role) => {
  const now = permissionsFor(role);
  const def = defaultPermissionsFor(role);
  return now.length !== def.length || now.some((p) => !def.includes(p));
};

async function RolesContent({ searchParams }: Pick<PageProps<"/roles">, "searchParams">) {
  const { user, allowed } = await authorize("roles.view");
  if (!allowed) return <AccessDenied />;
  const sp = await searchParams;
  const isAdmin = user.role === "admin";
  const wanted = firstParam(sp.edit);
  const editing: Role = (EDITABLE_ROLES as string[]).includes(wanted) ? (wanted as Role) : EDITABLE_ROLES[0];
  const [counts, stored] = await Promise.all([roleCounts(), getRolePermissionOverrides()]);
  const now = requestTime();
  const total = ALL_PERMISSIONS.length;
  const customized = EDITABLE_ROLES.filter(isCustomized);
  const people = ROLES.reduce((n, r) => n + counts[r], 0);

  const tiles: StockTile[] = [
    { label: "Roles", value: String(ROLES.length), hint: `${total} permissions across ${PERMISSION_GROUPS.length} areas`, icon: ShieldCheck, tone: "primary" },
    { label: "People with a login", value: String(people), hint: "Active logins across all roles", icon: Users, tone: "muted", href: "/employees?access=with" },
    {
      label: "Customized roles",
      value: String(customized.length),
      hint: customized.length ? customized.map((r) => ROLE_INFO[r].label).join(", ") : "Every role uses its defaults",
      icon: SlidersHorizontal,
      tone: customized.length ? "warning" : "success",
    },
    {
      label: "Last changed",
      value: stored.updatedAt ? formatRelative(stored.updatedAt, now) : "Never",
      hint: stored.updatedAt ? `by ${stored.updatedByName ?? "an administrator"}` : "Built-in defaults",
      icon: History,
      tone: "muted",
      href: isAdmin ? "/audit-logs?group=role" : undefined,
    },
  ];

  return (
    <div className="grid gap-6">
      <StockTiles tiles={tiles} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {ROLES.map((role, i) => {
          const n = permissionsFor(role).length;
          const custom = role !== "admin" && isCustomized(role);
          return (
            <article key={role} className="rol-card relative flex flex-col rounded-xl" data-access={role} style={{ "--i": i } as CSSProperties}>
              <div className="grid flex-1 content-start gap-3 p-4">
                <div className="flex items-start justify-between gap-2">
                  <span className="rol-icon flex size-10 items-center justify-center rounded-xl" aria-hidden>
                    {role === "admin" ? <ShieldCheck className="size-5" /> : <KeyRound className="size-5" />}
                  </span>
                  <Badge variant={counts[role] > 0 ? "default" : "muted"}>
                    {counts[role]} {counts[role] === 1 ? "user" : "users"}
                  </Badge>
                </div>
                <div className="grid gap-1">
                  <h2 className="flex flex-wrap items-center gap-1.5 font-bold">
                    {ROLE_INFO[role].label}
                    {role === "admin" && (
                      <span className="rol-tag" data-kind="required">
                        <Lock className="size-3" aria-hidden /> Fixed
                      </span>
                    )}
                    {custom && <span className="rol-custom">Customized</span>}
                  </h2>
                  <p className="text-xs leading-relaxed text-subtle">{ROLE_INFO[role].description}</p>
                </div>
                <div className="grid gap-1">
                  <span className="flex justify-between text-[11px] text-subtle tabular-nums">
                    <span>Permissions</span>
                    <span>
                      <strong className="text-foreground">{n}</strong> / {total}
                    </span>
                  </span>
                  <span className="rol-meter" aria-hidden>
                    <span style={{ width: `${(n / total) * 100}%` }} />
                  </span>
                </div>
              </div>
              <div className="relative z-10 flex flex-wrap gap-1 border-t border-border px-2 py-1.5">
                <Link href={`/employees?access=${role}`} className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "flex-1")}>
                  <Users /> People
                </Link>
                {isAdmin && role !== "admin" && (
                  <Link href={`/roles?edit=${role}#editor`} className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "flex-1")}>
                    <PencilLine /> Edit
                  </Link>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {isAdmin ? (
        <section id="editor" aria-label="Edit role permissions" className="surface grid scroll-mt-20 gap-4 rounded-xl p-4 sm:p-5">
          <div className="grid gap-1">
            <h2 className="text-base font-bold">Edit what a role can do</h2>
            <p className="text-sm text-subtle">Turn permissions on or off for a role. Admin always keeps every permission, and every role keeps the dashboard. Each change is recorded in the audit log.</p>
          </div>
          <nav aria-label="Role to edit" className="flex flex-wrap gap-1.5">
            {EDITABLE_ROLES.map((r) => (
              <Link key={r} href={`/roles?edit=${r}#editor`} className="rol-tab" data-access={r} data-active={editing === r ? "" : undefined} aria-current={editing === r ? "page" : undefined}>
                <span className="emp-dot" aria-hidden />
                {ROLE_INFO[r].label}
                {isCustomized(r) && <span className="rol-tab-dot" title="Customized" />}
              </Link>
            ))}
          </nav>
          <RoleEditor
            key={`${editing}:${permissionsFor(editing).join(",")}`}
            role={editing}
            label={ROLE_INFO[editing].label}
            users={counts[editing]}
            current={permissionsFor(editing)}
            defaults={[...defaultPermissionsFor(editing)]}
          />
        </section>
      ) : (
        <p className="rfd-tip flex items-center gap-2.5 rounded-xl px-4 py-3 text-sm">
          <Lock className="size-4 shrink-0" aria-hidden /> Only an administrator can change what a role may do.
        </p>
      )}

      <Card className="animate-in overflow-hidden">
        <div className="flex flex-wrap items-end justify-between gap-3 px-4 pt-4 pb-3 sm:px-5">
          <div className="grid gap-1">
            <h2 className="text-[15px] font-semibold tracking-tight">Permission matrix</h2>
            <p className="text-sm text-subtle">What every role can do right now{stored.updatedAt ? ` · last changed ${formatDateTime(stored.updatedAt)}` : ""}.</p>
          </div>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-subtle">
            <li className="inline-flex items-center gap-1.5">
              <span className="rol-cell" data-state="on">
                <Check className="size-3" />
              </span>
              Allowed
            </li>
            <li className="inline-flex items-center gap-1.5">
              <span className="rol-cell" data-state="added">
                <Plus className="size-3" />
              </span>
              Added by an admin
            </li>
            <li className="inline-flex items-center gap-1.5">
              <span className="rol-cell" data-state="removed">
                <Minus className="size-3" />
              </span>
              Removed by an admin
            </li>
          </ul>
        </div>
        <Table>
          <THead>
            <TR className="hover:bg-transparent">
              <TH className="min-w-64">Permission</TH>
              {ROLES.map((r) => (
                <TH key={r} className="text-center">
                  <span className="rol-th" data-access={r}>
                    {ROLE_INFO[r].label}
                  </span>
                </TH>
              ))}
            </TR>
          </THead>
          <TBody>
            {PERMISSION_GROUPS.map((group) => {
              const live = group.part <= LIVE_PART;
              return (
                <GroupRows key={group.group} name={group.group} part={group.part} live={live} permissions={Object.entries(group.permissions) as [Permission, string][]} />
              );
            })}
          </TBody>
        </Table>
      </Card>
    </div>
  );
}

function GroupRows({ name, part, live, permissions }: { name: string; part: number; live: boolean; permissions: [Permission, string][] }) {
  return (
    <>
      <TR className="rol-group-row hover:bg-transparent">
        <TD colSpan={ROLES.length + 1} className="py-2.5">
          <span className="flex items-center gap-2 text-xs font-bold tracking-wide uppercase">
            {name}
            {!live && <Badge variant="muted">Part {part}</Badge>}
          </span>
        </TD>
      </TR>
      {permissions.map(([key, label]) => (
        <TR key={key} className="rol-row">
          <TD>
            <div className="grid">
              <span className="font-medium">{label}</span>
              <span className="font-mono text-[11px] text-subtle">{key}</span>
            </div>
          </TD>
          {ROLES.map((role) => {
            const on = permissionsFor(role).includes(key);
            const byDefault = defaultPermissionsFor(role).includes(key);
            const state = on ? (byDefault ? "on" : "added") : byDefault ? "removed" : "off";
            return (
              <TD key={role} className="text-center">
                <span
                  className="rol-cell mx-auto"
                  data-state={state}
                  aria-label={state === "on" ? "Allowed" : state === "added" ? "Allowed (added by an admin)" : state === "removed" ? "Not allowed (removed by an admin)" : "Not allowed"}
                  title={state === "added" ? "Added by an admin" : state === "removed" ? "Removed by an admin" : undefined}
                >
                  {state === "on" ? <Check className="size-3.5" /> : state === "added" ? <Plus className="size-3.5" /> : <Minus className="size-3.5" />}
                </span>
              </TD>
            );
          })}
        </TR>
      ))}
    </>
  );
}
