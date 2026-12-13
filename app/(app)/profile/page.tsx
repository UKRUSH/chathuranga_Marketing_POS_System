import { Suspense } from "react";
import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import { KeyRound, MonitorSmartphone, UserRound } from "lucide-react";
import { ChangePasswordForm } from "@/components/auth/change-password-form";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/page-header";
import { CardSkeleton } from "@/components/ui/skeleton";
import { requireUser } from "@/lib/auth/dal";
import { ROLE_INFO } from "@/lib/auth/permissions";
import { listUserSessions } from "@/lib/data/sessions";
import { getDb, schema } from "@/lib/db";
import { formatDate, formatDateTime } from "@/lib/format";
import { SessionsList } from "./sessions-list";
import { requestTime } from "@/lib/now";

export const metadata: Metadata = { title: "My profile" };

export default function ProfilePage() {
  return (
    <div className="grid gap-6">
      <PageHeader title="My profile & security" description="Your details, password and the devices signed in to your account." />
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="grid content-start gap-6">
          <Suspense fallback={<CardSkeleton />}>
            <MyDetails />
          </Suspense>
          <Card className="animate-in">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <KeyRound className="size-4 text-primary" aria-hidden /> Change password
              </CardTitle>
              <CardDescription>Changing your password signs out your other devices.</CardDescription>
            </CardHeader>
            <CardContent>
              <ChangePasswordForm />
            </CardContent>
          </Card>
        </div>
        <Suspense fallback={<CardSkeleton />}>
          <MyDevices />
        </Suspense>
      </div>
    </div>
  );
}

async function MyDetails() {
  const user = await requireUser();
  const db = await getDb();
  const [row] = await db
    .select({ employee: schema.employees, lastLoginAt: schema.users.lastLoginAt, passwordChangedAt: schema.users.passwordChangedAt })
    .from(schema.users)
    .innerJoin(schema.employees, eq(schema.employees.id, schema.users.employeeId))
    .where(eq(schema.users.id, user.id));
  const e = row.employee;

  const items: [string, string][] = [
    ["Employee code", e.code],
    ["Designation", e.designation],
    ["Mobile", e.phone],
    ["Email", e.email ?? "—"],
    ["NIC", e.nic ?? "—"],
    ["Joined on", formatDate(e.joinedOn)],
    ["Last sign-in", formatDateTime(row.lastLoginAt)],
    ["Password last changed", formatDateTime(row.passwordChangedAt)],
  ];

  return (
    <Card className="animate-in">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <UserRound className="size-4 text-primary" aria-hidden /> My details
        </CardTitle>
        <CardDescription>To correct your details, contact an administrator.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-5">
        <div className="flex items-center gap-4">
          <Avatar name={user.fullName} className="size-14 text-base" />
          <div className="grid gap-1">
            <p className="text-lg font-bold">{user.fullName}</p>
            <p className="flex items-center gap-2 text-sm text-subtle">
              <span className="font-mono">@{user.username}</span>
              <Badge>{ROLE_INFO[user.role].label}</Badge>
            </p>
          </div>
        </div>
        <dl className="surface-muted grid grid-cols-1 gap-x-4 gap-y-3 rounded-lg p-4 text-sm sm:grid-cols-2">
          {items.map(([label, value]) => (
            <div key={label} className="grid gap-0.5">
              <dt className="text-xs text-subtle">{label}</dt>
              <dd className="font-medium">{value}</dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  );
}

async function MyDevices() {
  const user = await requireUser();
  const sessions = await listUserSessions(user.id);
  const now = requestTime();

  return (
    <Card className="animate-in content-start self-start">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <MonitorSmartphone className="size-4 text-primary" aria-hidden /> Signed-in devices
        </CardTitle>
        <CardDescription>
          Don&apos;t recognise a device? Sign it out and change your password. Sessions end after 7 days without use.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <SessionsList
          now={now}
          sessions={sessions.map((s) => ({
            id: s.id,
            createdAt: s.createdAt,
            lastSeenAt: s.lastSeenAt,
            ipAddress: s.ipAddress,
            userAgent: s.userAgent,
            current: s.id === user.sessionId,
          }))}
        />
      </CardContent>
    </Card>
  );
}
