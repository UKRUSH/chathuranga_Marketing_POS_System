"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle, Lock, RotateCcw, Save, ShieldAlert, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { BLOCKED_PERMISSIONS, PERMISSION_GROUPS, PERMISSION_LABELS, REQUIRED_PERMISSIONS, SENSITIVE_PERMISSIONS, type Permission, type Role } from "@/lib/auth/permissions";
import { cn } from "@/lib/utils";
import { saveRolePermissions } from "./actions";

/** Admin editor for one role's permissions. */
export function RoleEditor({
  role,
  label,
  users,
  current,
  defaults,
}: {
  role: string;
  label: string;
  users: number;
  current: Permission[];
  defaults: Permission[];
}) {
  const router = useRouter();
  const [draft, setDraft] = useState<Set<Permission>>(() => new Set(current));
  const [confirm, setConfirm] = useState<Permission[] | null>(null);
  const [pending, start] = useTransition();

  const currentSet = useMemo(() => new Set(current), [current]);
  const defaultSet = useMemo(() => new Set(defaults), [defaults]);
  const added = [...draft].filter((p) => !currentSet.has(p));
  const removed = current.filter((p) => !draft.has(p));
  const dirty = added.length + removed.length > 0;
  const customized = current.length !== defaults.length || current.some((p) => !defaultSet.has(p));
  const total = PERMISSION_GROUPS.reduce((n, g) => n + Object.keys(g.permissions).length, 0);

  const blocked = (p: Permission) => BLOCKED_PERMISSIONS[role as Role]?.includes(p) ?? false;
  const toggle = (p: Permission, on: boolean) => {
    if (REQUIRED_PERMISSIONS.includes(p) || blocked(p)) return;
    setDraft((s) => {
      const next = new Set(s);
      if (on) next.add(p);
      else next.delete(p);
      return next;
    });
  };

  const save = (list: Permission[] | null) =>
    start(async () => {
      const result = await saveRolePermissions(role, list);
      if (result.status === "error") return void toast.error(result.message ?? "Could not save.");
      toast.success(result.message ?? "Saved.");
      setConfirm(null);
      router.refresh();
    });

  const submit = () => {
    const risky = added.filter((p) => SENSITIVE_PERMISSIONS.includes(p));
    if (risky.length) setConfirm(risky);
    else save([...draft]);
  };

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-subtle">
          <strong className="font-semibold text-foreground tabular-nums">{draft.size}</strong> of {total} permissions · {users} {users === 1 ? "person has" : "people have"} this role
          {customized && <span className="rol-custom ml-2">Customized</span>}
        </p>
        {customized && (
          <Button variant="outline" size="sm" onClick={() => save(null)} disabled={pending}>
            <RotateCcw /> Reset to defaults
          </Button>
        )}
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        {PERMISSION_GROUPS.map((g) => {
          const keys = Object.keys(g.permissions) as Permission[];
          const on = keys.filter((p) => draft.has(p)).length;
          const editable = keys.filter((p) => !REQUIRED_PERMISSIONS.includes(p));
          return (
            <section key={g.group} className="rol-group grid content-start rounded-xl" aria-label={g.group}>
              <header className="flex items-center justify-between gap-2 border-b border-border px-4 py-2.5">
                <h3 className="text-sm font-bold">
                  {g.group} <span className="ml-1 text-xs font-medium text-subtle tabular-nums">{on}/{keys.length}</span>
                </h3>
                <span className="flex gap-1">
                  <button type="button" className="rol-mini" onClick={() => editable.forEach((p) => toggle(p, true))} disabled={pending}>
                    All
                  </button>
                  <button type="button" className="rol-mini" onClick={() => editable.forEach((p) => toggle(p, false))} disabled={pending}>
                    None
                  </button>
                </span>
              </header>
              <ul className="divide-y divide-border">
                {keys.map((p) => {
                  const never = blocked(p);
                  const checked = draft.has(p) && !never;
                  const required = REQUIRED_PERMISSIONS.includes(p);
                  const sensitive = SENSITIVE_PERMISSIONS.includes(p);
                  const vsDefault = checked && !defaultSet.has(p) ? "added" : !checked && defaultSet.has(p) ? "removed" : null;
                  const unsaved = checked !== currentSet.has(p);
                  return (
                    <li key={p}>
                      <label className={cn("rol-perm flex cursor-pointer items-center gap-3 px-4 py-2.5", (required || never) && "cursor-not-allowed opacity-70")} data-unsaved={unsaved ? "" : undefined}>
                        <span className="grid min-w-0 flex-1 leading-tight">
                          <span className="flex flex-wrap items-center gap-1.5 text-sm font-medium">
                            {PERMISSION_LABELS[p]}
                            {sensitive && (
                              <span className="rol-tag" data-kind="sensitive" title="A powerful permission — grant it with care">
                                <ShieldAlert className="size-3" aria-hidden /> Sensitive
                              </span>
                            )}
                            {never && (
                              <span className="rol-tag" data-kind="removed" title="This role can never have this">
                                <Lock className="size-3" aria-hidden /> Not for this role
                              </span>
                            )}
                            {required && (
                              <span className="rol-tag" data-kind="required" title="Every role keeps this">
                                <Lock className="size-3" aria-hidden /> Always on
                              </span>
                            )}
                            {vsDefault && (
                              <span className="rol-tag" data-kind={vsDefault} title={vsDefault === "added" ? "Not in this role's defaults" : "Part of this role's defaults"}>
                                {vsDefault === "added" ? "Added" : "Removed"}
                              </span>
                            )}
                          </span>
                          <span className="font-mono text-[11px] text-subtle">{p}</span>
                        </span>
                        <input
                          type="checkbox"
                          role="switch"
                          className="rol-switch"
                          checked={checked}
                          disabled={required || never || pending}
                          onChange={(e) => toggle(p, e.target.checked)}
                          aria-label={`${PERMISSION_LABELS[p]} for ${label}`}
                        />
                      </label>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>

      <div className="rol-savebar sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl px-4 py-3" data-dirty={dirty ? "" : undefined}>
        <p className="text-sm">
          {dirty ? (
            <>
              <strong className="font-semibold">Unsaved changes</strong>
              <span className="text-subtle">
                {" "}
                · {added.length} to add · {removed.length} to remove
              </span>
            </>
          ) : (
            <span className="text-subtle">Changes apply to everyone with the {label} role straight away.</span>
          )}
        </p>
        <span className="flex gap-2">
          <Button variant="ghost" size="sm" onClick={() => setDraft(new Set(current))} disabled={!dirty || pending}>
            <Undo2 /> Discard
          </Button>
          <Button size="sm" onClick={submit} disabled={!dirty || pending}>
            {pending ? <LoaderCircle className="animate-spin" /> : <Save />} Save {label}
          </Button>
        </span>
      </div>

      {confirm && (
        <Dialog open onClose={() => !pending && setConfirm(null)} title={`Give ${label} sensitive permissions?`} description="These let people do things that are normally kept for administrators.">
          <div className="grid gap-4">
            <ul className="grid gap-1.5 text-sm">
              {confirm.map((p) => (
                <li key={p} className="flex items-center gap-2">
                  <ShieldAlert className="size-4 shrink-0 text-[color-mix(in_oklch,var(--chart-3)_55%,var(--foreground))]" aria-hidden />
                  {PERMISSION_LABELS[p]}
                </li>
              ))}
            </ul>
            {confirm.includes("users.manage") && (
              <p className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
                “Manage user accounts” lets {label} users create logins and change roles — including making someone an Admin.
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setConfirm(null)} disabled={pending}>
                Back
              </Button>
              <Button onClick={() => save([...draft])} disabled={pending}>
                {pending ? <LoaderCircle className="animate-spin" /> : <ShieldAlert />} Grant and save
              </Button>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  );
}
