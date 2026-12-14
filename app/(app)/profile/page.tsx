import { cache, Suspense, type CSSProperties, type ReactNode } from "react";
import type { Metadata } from "next";
import { eq } from "drizzle-orm";
import {
  BadgeCheck,
  Briefcase,
  CalendarDays,
  CircleAlert,
  CircleCheck,
  Hash,
  IdCard,
  KeyRound,
  LogIn,
  Mail,
  MapPin,
  MonitorSmartphone,
  Phone,
  ShieldCheck,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { ChangePasswordForm } from "@/components/auth/change-password-form";
import { Avatar } from "@/components/ui/avatar";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CardSkeleton, Skeleton } from "@/components/ui/skeleton";
import { requireUser, type CurrentUser } from "@/lib/auth/dal";
import { ROLE_INFO } from "@/lib/auth/permissions";
import { listUserSessions } from "@/lib/data/sessions";
import { getDb, schema } from "@/lib/db";
import { formatDate, formatDateTime, formatRelative } from "@/lib/format";
import { requestTime } from "@/lib/now";
import { formatPhone } from "@/lib/phone";
import { cn } from "@/lib/utils";
import { SessionsList } from "./sessions-list";

export const metadata: Metadata = { title: "My profile" };

const PASSWORD_MAX_AGE_DAYS = 90;

export default function ProfilePage() {
  return (
    <div className="grid grid-cols-1 gap-6">
      <Suspense fallback={<Skeleton className="h-48 rounded-2xl" />}>
        <ProfileHero />
      </Suspense>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <div className="grid min-w-0 content-start gap-6">
          <Suspense fallback={<CardSkeleton />}>
            <MyDetails />
          </Suspense>
          <Card className="animate-in">
            <CardHeader>
              <CardTitle className="flex items-center gap-2.5">
                <TitleIcon icon={KeyRound} /> Change password
              </CardTitle>
              <CardDescription>Changing your password signs out your other devices. Use something only you know — never share it.</CardDescription>
            </CardHeader>
            <CardContent>
              <ChangePasswordForm />
            </CardContent>
          </Card>
        </div>
        <div className="grid min-w-0 content-start gap-6">
          <Suspense fallback={<CardSkeleton />}>
            <SecurityCard />
          </Suspense>
          <Suspense fallback={<CardSkeleton />}>
            <MyDevices />
          </Suspense>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Data (shared by the sections in one request)                         */
/* ------------------------------------------------------------------ */

const loadProfile = cache(async (user: CurrentUser) => {
  const db = await getDb();
  const [[row], sessions] = await Promise.all([
    db
      .select({
        employee: schema.employees,
        lastLoginAt: schema.users.lastLoginAt,
        passwordChangedAt: schema.users.passwordChangedAt,
        failedLoginAttempts: schema.users.failedLoginAttempts,
        accountCreatedAt: schema.users.createdAt,
      })
      .from(schema.users)
      .innerJoin(schema.employees, eq(schema.employees.id, schema.users.employeeId))
      .where(eq(schema.users.id, user.id)),
    listUserSessions(user.id),
  ]);
  return { ...row, sessions };
});

type Check = { ok: boolean; title: string; detail: string };

function securityChecks(p: Awaited<ReturnType<typeof loadProfile>>, now: number): Check[] {
  const ageDays = p.passwordChangedAt ? Math.floor((now - new Date(p.passwordChangedAt).getTime()) / 86_400_000) : null;
  const devices = p.sessions.length;
  return [
    {
      ok: !!p.passwordChangedAt,
      title: "Your own password",
      detail: p.passwordChangedAt ? "You replaced the temporary password you were given." : "You are still using a temporary password.",
    },
    {
      ok: ageDays != null && ageDays <= PASSWORD_MAX_AGE_DAYS,
      title: `Password changed in the last ${PASSWORD_MAX_AGE_DAYS} days`,
      detail:
        ageDays == null
          ? "Set your own password."
          : ageDays === 0
            ? "Changed today."
            : `Changed ${ageDays} day${ageDays === 1 ? "" : "s"} ago${ageDays > PASSWORD_MAX_AGE_DAYS ? " — time for a new one." : "."}`,
    },
    {
      ok: devices <= 2,
      title: devices <= 1 ? "Signed in on this device only" : `Signed in on ${devices} devices`,
      detail: devices <= 2 ? "Nothing unexpected." : "Sign out the devices you no longer use.",
    },
    {
      ok: p.failedLoginAttempts === 0,
      title: "No failed sign-in attempts",
      detail:
        p.failedLoginAttempts === 0
          ? "Nobody has tried a wrong password since your last sign-in."
          : `${p.failedLoginAttempts} wrong password${p.failedLoginAttempts === 1 ? "" : "s"} since your last sign-in. If it wasn't you, change your password.`,
    },
  ];
}

/* ------------------------------------------------------------------ */
/* Sections                                                             */
/* ------------------------------------------------------------------ */

async function ProfileHero() {
  const user = await requireUser();
  const p = await loadProfile(user);
  const now = requestTime();
  const checks = securityChecks(p, now);
  const passed = checks.filter((c) => c.ok).length;
  const chips: { icon: LucideIcon; text: string }[] = [
    { icon: BadgeCheck, text: "Account active" },
    { icon: CalendarDays, text: `With us since ${formatDate(p.employee.joinedOn ?? p.accountCreatedAt)}` },
    ...(p.lastLoginAt ? [{ icon: LogIn, text: `Signed in ${formatRelative(p.lastLoginAt, now)}` }] : []),
  ];

  return (
    <section className="animate-in relative overflow-hidden rounded-2xl bg-nav text-nav-strong shadow-[var(--shadow-card)]">
      <div className="absolute inset-y-0 left-0 w-1 bg-[linear-gradient(180deg,var(--primary),var(--chart-2))]" aria-hidden />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(color-mix(in_oklch,var(--nav-fg-strong)_9%,transparent)_1px,transparent_1px)] [mask-image:linear-gradient(90deg,transparent_30%,black)] [background-size:16px_16px]"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute -top-28 -right-20 size-80 rounded-full bg-[radial-gradient(closest-side,color-mix(in_oklch,var(--primary)_26%,transparent),transparent)]"
      />

      <div className="relative flex flex-col gap-6 p-6 sm:p-8 md:flex-row md:items-center md:justify-between">
        <div className="flex min-w-0 flex-col items-start gap-4 sm:flex-row sm:items-center sm:gap-5">
          <span className="rounded-full bg-[linear-gradient(135deg,var(--primary),var(--chart-2))] p-[3px] shadow-lg">
            <Avatar name={user.fullName} className="size-16 text-xl ring-4 ring-nav sm:size-24 sm:text-3xl" />
          </span>
          <div className="grid min-w-0 gap-2">
            <p className="text-xs font-semibold tracking-[0.12em] text-primary uppercase">My profile &amp; security</p>
            <h1 className="text-2xl font-bold tracking-tight text-balance sm:text-[30px]">{user.fullName}</h1>
            <p className="flex flex-wrap items-center gap-2 text-sm text-nav-foreground">
              <span className="font-mono">@{user.username}</span>
              <span className="rounded-md bg-primary px-2 py-0.5 text-[11.5px] font-semibold text-primary-foreground">{ROLE_INFO[user.role].label}</span>
              <span>{user.designation}</span>
              <span aria-hidden>·</span>
              <span className="font-mono text-xs">{user.employeeCode}</span>
            </p>
            <ul className="flex flex-wrap gap-2 pt-1">
              {chips.map(({ icon: Icon, text }) => (
                <li key={text} className="inline-flex items-center gap-1.5 rounded-full border border-nav-border bg-nav-hover px-3 py-1 text-xs font-medium text-nav-foreground">
                  <Icon className="size-3.5 text-primary" aria-hidden /> {text}
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="flex items-center gap-4 rounded-xl border border-nav-border bg-nav-hover/70 p-4 md:w-72">
          <ScoreRing passed={passed} total={checks.length} />
          <div className="grid gap-0.5">
            <p className="text-sm font-semibold">Account security</p>
            <p className="text-xs leading-snug text-nav-muted">
              {passed === checks.length ? "Everything looks good." : `${checks.length - passed} thing${checks.length - passed === 1 ? "" : "s"} to look at — see the checklist.`}
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

function ScoreRing({ passed, total }: { passed: number; total: number }) {
  const pct = total ? passed / total : 0;
  const r = 26;
  const length = 2 * Math.PI * r;
  const color = pct === 1 ? "var(--chart-2)" : pct >= 0.75 ? "var(--primary)" : pct >= 0.5 ? "var(--chart-3)" : "var(--destructive)";
  return (
    <div className="relative size-16 shrink-0" role="img" aria-label={`${passed} of ${total} security checks passed`}>
      <svg viewBox="0 0 64 64" className="size-16 -rotate-90">
        <circle cx="32" cy="32" r={r} fill="none" strokeWidth="6" className="stroke-[color-mix(in_oklch,var(--nav-fg-strong)_12%,transparent)]" />
        <circle
          cx="32"
          cy="32"
          r={r}
          fill="none"
          strokeWidth="6"
          strokeLinecap="round"
          stroke={color}
          strokeDasharray={length}
          strokeDashoffset={length * (1 - pct)}
          className="profile-ring"
          style={{ "--ring-length": `${length}` } as CSSProperties}
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-sm font-extrabold tabular-nums">
        {passed}/{total}
      </span>
    </div>
  );
}

function TitleIcon({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary/12 text-primary" aria-hidden>
      <Icon className="size-3.5" />
    </span>
  );
}

function DetailTile({ icon: Icon, label, children, wide }: { icon: LucideIcon; label: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={cn("surface-muted flex min-w-0 items-center gap-3 rounded-xl p-3", wide && "sm:col-span-2")}>
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary" aria-hidden>
        <Icon className="size-4" />
      </span>
      <div className="grid min-w-0 gap-0.5">
        <dt className="text-[11px] font-semibold tracking-wide text-subtle uppercase">{label}</dt>
        <dd className="truncate text-sm font-medium">{children}</dd>
      </div>
    </div>
  );
}

async function MyDetails() {
  const user = await requireUser();
  const p = await loadProfile(user);
  const e = p.employee;
  const none = <span className="text-subtle">Not given</span>;

  return (
    <Card className="animate-in">
      <CardHeader>
        <CardTitle className="flex items-center gap-2.5">
          <TitleIcon icon={UserRound} /> My details
        </CardTitle>
        <CardDescription>Your employee record. To correct anything, ask an administrator.</CardDescription>
      </CardHeader>
      <CardContent>
        <dl className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <DetailTile icon={Hash} label="Employee code">
            <span className="font-mono">{e.code}</span>
          </DetailTile>
          <DetailTile icon={Briefcase} label="Designation">
            {e.designation}
          </DetailTile>
          <DetailTile icon={Phone} label="Mobile">
            {formatPhone(e.phone)}
          </DetailTile>
          <DetailTile icon={Mail} label="Email">
            {e.email ?? none}
          </DetailTile>
          <DetailTile icon={IdCard} label="NIC">
            {e.nic ?? none}
          </DetailTile>
          <DetailTile icon={CalendarDays} label="Joined on">
            {e.joinedOn ? formatDate(e.joinedOn) : none}
          </DetailTile>
          {e.address && (
            <DetailTile icon={MapPin} label="Address" wide>
              {e.address}
            </DetailTile>
          )}
          <DetailTile icon={LogIn} label="Last sign-in">
            {p.lastLoginAt ? formatDateTime(p.lastLoginAt) : "—"}
          </DetailTile>
          <DetailTile icon={KeyRound} label="Password last changed">
            {p.passwordChangedAt ? formatDateTime(p.passwordChangedAt) : "Never"}
          </DetailTile>
        </dl>
      </CardContent>
    </Card>
  );
}

async function SecurityCard() {
  const user = await requireUser();
  const p = await loadProfile(user);
  const checks = securityChecks(p, requestTime());
  return (
    <Card className="animate-in">
      <CardHeader>
        <CardTitle className="flex items-center gap-2.5">
          <TitleIcon icon={ShieldCheck} /> Security checklist
        </CardTitle>
        <CardDescription>Quick checks that keep your account safe.</CardDescription>
      </CardHeader>
      <CardContent>
        <ul className="grid gap-2">
          {checks.map((c) => (
            <li
              key={c.title}
              className={cn(
                "flex items-start gap-3 rounded-xl border border-l-[3px] border-border p-3",
                c.ok ? "border-l-[var(--chart-2)]" : "border-l-[var(--chart-3)] bg-warning/8",
              )}
            >
              {c.ok ? (
                <CircleCheck className="mt-0.5 size-[18px] shrink-0 text-[var(--chart-2)]" aria-label="Done" />
              ) : (
                <CircleAlert className="mt-0.5 size-[18px] shrink-0 text-[color-mix(in_oklch,var(--chart-3)_55%,var(--foreground))]" aria-label="Needs attention" />
              )}
              <span className="grid gap-0.5">
                <span className="text-sm font-semibold">{c.title}</span>
                <span className="text-xs text-subtle">{c.detail}</span>
              </span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

async function MyDevices() {
  const user = await requireUser();
  const { sessions } = await loadProfile(user);
  const now = requestTime();

  return (
    <Card className="animate-in">
      <CardHeader>
        <CardTitle className="flex items-center gap-2.5">
          <TitleIcon icon={MonitorSmartphone} /> Signed-in devices
          <span className="rounded-full bg-foreground/8 px-2 py-0.5 text-[11px] font-bold text-subtle tabular-nums">{sessions.length}</span>
        </CardTitle>
        <CardDescription>Don&apos;t recognise a device? Sign it out and change your password. Sessions end after 7 days without use.</CardDescription>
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
