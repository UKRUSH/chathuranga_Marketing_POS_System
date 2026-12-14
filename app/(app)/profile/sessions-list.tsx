"use client";

import { Globe, Laptop, LogOut, Smartphone } from "lucide-react";
import { revokeMyOtherSessions, revokeMySession } from "@/app/actions/auth";
import { ActionButton } from "@/components/action-button";
import { describeDevice, formatDateTime, formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";

export type SessionView = {
  id: string;
  createdAt: Date;
  lastSeenAt: Date;
  ipAddress: string | null;
  userAgent: string | null;
  current: boolean;
};

const ACTIVE_MS = 10 * 60 * 1000;

export function SessionsList({ sessions, now }: { sessions: SessionView[]; now: number }) {
  const others = sessions.filter((s) => !s.current).length;
  // This device first, then the most recently used.
  const ordered = [...sessions].sort((a, b) => Number(b.current) - Number(a.current) || new Date(b.lastSeenAt).getTime() - new Date(a.lastSeenAt).getTime());

  return (
    <div className="grid gap-4">
      <ul className="grid gap-2.5">
        {ordered.map((s) => {
          const mobile = /Android|iPhone|iPad|Mobile/i.test(s.userAgent ?? "");
          const Icon = mobile ? Smartphone : Laptop;
          const active = s.current || now - new Date(s.lastSeenAt).getTime() < ACTIVE_MS;
          return (
            <li
              key={s.id}
              className={cn(
                "flex items-center gap-3 rounded-xl border p-3.5 transition-colors",
                s.current ? "border-[color-mix(in_oklch,var(--chart-2)_45%,var(--border))] bg-success/8" : "surface-muted",
              )}
            >
              <span
                className={cn(
                  "relative flex size-11 shrink-0 items-center justify-center rounded-xl",
                  s.current ? "bg-[color-mix(in_oklch,var(--chart-2)_18%,transparent)] text-[color-mix(in_oklch,var(--chart-4)_70%,var(--foreground))]" : "bg-primary/12 text-primary",
                )}
              >
                <Icon className="size-5" aria-hidden />
                {active && <span className="absolute -top-0.5 -right-0.5 size-3 rounded-full bg-success ring-2 ring-surface" aria-hidden />}
              </span>
              <div className="grid min-w-0 flex-1 gap-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold">{describeDevice(s.userAgent)}</span>
                  {s.current ? (
                    <span className="rounded-full bg-success/20 px-2 py-0.5 text-[11px] font-bold text-[color-mix(in_oklch,var(--chart-4)_70%,var(--foreground))]">This device</span>
                  ) : active ? (
                    <span className="text-[11px] font-semibold text-[color-mix(in_oklch,var(--chart-4)_70%,var(--foreground))]">Active now</span>
                  ) : null}
                </div>
                <span className="flex flex-wrap items-center gap-x-2 text-xs text-subtle">
                  <span className="inline-flex items-center gap-1">
                    <Globe className="size-3" aria-hidden /> {s.ipAddress ?? "Unknown IP"}
                  </span>
                  <span aria-hidden>·</span>
                  <span>{s.current ? "in use now" : `active ${formatRelative(s.lastSeenAt, now)}`}</span>
                  <span aria-hidden>·</span>
                  <span>signed in {formatDateTime(s.createdAt)}</span>
                </span>
              </div>
              {!s.current && (
                <ActionButton variant="ghost" size="icon-sm" action={revokeMySession.bind(null, s.id)} className="shrink-0">
                  <LogOut />
                  <span className="sr-only">Sign out this device</span>
                </ActionButton>
              )}
            </li>
          );
        })}
      </ul>
      {others > 0 && (
        <ActionButton
          variant="destructive-outline"
          action={revokeMyOtherSessions}
          className="justify-self-start"
          confirm={{
            title: "Sign out all other devices?",
            description: `${others} other device${others === 1 ? "" : "s"} will be signed out. You stay signed in here.`,
            confirmLabel: "Sign out others",
            destructive: true,
          }}
        >
          <LogOut /> Sign out all other devices
        </ActionButton>
      )}
    </div>
  );
}
