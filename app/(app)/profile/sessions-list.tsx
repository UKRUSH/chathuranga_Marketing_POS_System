"use client";

import { Laptop, LogOut, Smartphone } from "lucide-react";
import { revokeMyOtherSessions, revokeMySession } from "@/app/actions/auth";
import { ActionButton } from "@/components/action-button";
import { Badge } from "@/components/ui/badge";
import { describeDevice, formatDateTime, formatRelative } from "@/lib/format";

export type SessionView = {
  id: string;
  createdAt: Date;
  lastSeenAt: Date;
  ipAddress: string | null;
  userAgent: string | null;
  current: boolean;
};

export function SessionsList({ sessions, now }: { sessions: SessionView[]; now: number }) {
  const others = sessions.filter((s) => !s.current).length;

  return (
    <div className="grid gap-4">
      <ul className="grid gap-2.5">
        {sessions.map((s) => {
          const mobile = /Android|iPhone|iPad|Mobile/i.test(s.userAgent ?? "");
          const Icon = mobile ? Smartphone : Laptop;
          return (
            <li key={s.id} className="surface-muted flex items-center gap-3 rounded-lg p-3.5">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
                <Icon className="size-5" aria-hidden />
              </span>
              <div className="grid min-w-0 flex-1 gap-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold">{describeDevice(s.userAgent)}</span>
                  {s.current && <Badge variant="success">This device</Badge>}
                </div>
                <span className="text-xs text-subtle">
                  {s.ipAddress ?? "Unknown IP"} · active {formatRelative(s.lastSeenAt, now)} · signed in {formatDateTime(s.createdAt)}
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
