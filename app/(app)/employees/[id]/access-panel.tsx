"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { KeyRound, LoaderCircle, Lock, LockOpen, LogOut, Power, PowerOff, ShieldCheck, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { ActionButton } from "@/components/action-button";
import { TempPasswordDialog } from "@/components/temp-password-dialog";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import { ROLE_INFO, ROLES, type Role } from "@/lib/auth/permissions";
import { formatDateTime } from "@/lib/format";
import { useFormAction } from "@/lib/use-form-action";
import type { FormState } from "@/lib/validation";
import {
  changeRole,
  createAccount,
  resetPassword,
  revokeAllSessions,
  setAccountActive,
  unlockAccount,
} from "./access-actions";

export type AccountView = {
  id: string;
  username: string;
  role: Role;
  isActive: boolean;
  mustChangePassword: boolean;
  failedLoginAttempts: number;
  lockedUntil: Date | null;
  lastLoginAt: Date | null;
  passwordChangedAt: Date | null;
  createdAt: Date;
};

function suggestUsername(fullName: string) {
  const parts = fullName.toLowerCase().replace(/[^a-z\s]/g, "").split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "";
  if (parts.length === 1) return parts[0].slice(0, 20);
  return `${parts[0]}.${parts[parts.length - 1]}`.slice(0, 32);
}

export function AccessPanel({
  employeeId,
  employeeName,
  employeeActive,
  account,
  activeSessions,
  isSelf,
  now,
}: {
  employeeId: string;
  employeeName: string;
  employeeActive: boolean;
  account: AccountView | null;
  activeSessions: number;
  isSelf: boolean;
  now: number;
}) {
  const [credentials, setCredentials] = useState<{ username: string; tempPassword: string } | null>(null);

  // The create-login form state lives here, not in the form: on success the page refreshes and
  // the form is replaced by the account details, so only this always-mounted panel sees the result.
  const boundCreate = useMemo(() => createAccount.bind(null, employeeId), [employeeId]);
  const [createState, createAction, creating, createKey] = useFormAction(boundCreate);
  const [shownFor, setShownFor] = useState<FormState | null>(null);
  if (createState.status === "success" && createState.data?.tempPassword && shownFor !== createState) {
    setShownFor(createState);
    setCredentials({ username: createState.data.username, tempPassword: createState.data.tempPassword });
  }
  useEffect(() => {
    if (createState.status === "success" && createState.message) toast.success(createState.message);
  }, [createState]);

  return (
    <Card className="animate-in">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ShieldCheck className="size-4 text-primary" aria-hidden /> System access
        </CardTitle>
        <CardDescription>
          {account ? "Login, role and security for this employee." : "This employee cannot sign in yet."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {account ? (
          <AccountDetails account={account} activeSessions={activeSessions} isSelf={isSelf} now={now} employeeName={employeeName} />
        ) : employeeActive ? (
          <CreateAccountForm key={createKey} employeeName={employeeName} state={createState} action={createAction} pending={creating} />
        ) : (
          <Alert variant="info">Reactivate this employee to create a login.</Alert>
        )}
      </CardContent>
      {credentials && <TempPasswordDialog credentials={credentials} onClose={() => setCredentials(null)} />}
    </Card>
  );
}

function CreateAccountForm({
  employeeName,
  state,
  action,
  pending,
}: {
  employeeName: string;
  state: FormState;
  action: (formData: FormData) => void;
  pending: boolean;
}) {
  const errors = state.fieldErrors ?? {};

  return (
    <form action={action} className="grid gap-4" noValidate>
      {state.status === "error" && state.message && !state.fieldErrors && <Alert variant="error">{state.message}</Alert>}
      <Field id="username" label="Username" error={errors.username} hint="Lower-case letters, numbers, dot, dash or underscore" required>
        <Input
          id="username"
          name="username"
          defaultValue={state.values?.username ?? suggestUsername(employeeName)}
          autoCapitalize="none"
          spellCheck={false}
          autoComplete="off"
          required
          aria-invalid={!!errors.username}
        />
      </Field>
      <Field id="role" label="Role" error={errors.role} required>
        <Select id="role" name="role" defaultValue={state.values?.role ?? ""} required aria-invalid={!!errors.role}>
          <option value="" disabled>
            Choose a role…
          </option>
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_INFO[r].label}
            </option>
          ))}
        </Select>
      </Field>
      <p className="text-xs text-subtle">A temporary password is generated. The employee must change it at first sign-in.</p>
      <SubmitButton pending={pending} pendingText="Creating…" className="justify-self-start">
        <UserPlus /> Create login
      </SubmitButton>
    </form>
  );
}

function RoleSelector({ account, disabled }: { account: AccountView; disabled: boolean }) {
  const [role, setRole] = useState<Role>(account.role);
  const [pending, startTransition] = useTransition();
  const [lastRole, setLastRole] = useState(account.role);
  if (account.role !== lastRole) {
    setLastRole(account.role);
    setRole(account.role);
  }

  function save() {
    startTransition(async () => {
      const result = await changeRole(account.id, role);
      if (result.status === "error") {
        toast.error(result.message);
        setRole(account.role);
      } else if (result.message) toast.success(result.message);
    });
  }

  return (
    <div className="grid gap-2">
      <div className="flex gap-2">
        <Select
          aria-label="Role"
          value={role}
          onChange={(e) => setRole(e.target.value as Role)}
          disabled={disabled || pending}
          className="h-10"
        >
          {role === "sales_rep" && <option disabled value={role}>Choose a new role?</option>}
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_INFO[r].label}
            </option>
          ))}
        </Select>
        {role !== account.role && (
          <Button size="md" onClick={save} disabled={pending} className="h-10">
            {pending && <LoaderCircle className="animate-spin" />} Save
          </Button>
        )}
      </div>
      <p className="text-xs text-subtle">{ROLE_INFO[role].description}</p>
    </div>
  );
}

function AccountDetails({
  account,
  activeSessions,
  isSelf,
  now,
  employeeName,
}: {
  account: AccountView;
  activeSessions: number;
  isSelf: boolean;
  now: number;
  employeeName: string;
}) {
  const locked = !!account.lockedUntil && account.lockedUntil.getTime() > now;

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-sm font-bold">@{account.username}</span>
        {account.isActive ? <Badge variant="success">Login active</Badge> : <Badge variant="destructive">Login disabled</Badge>}
        {locked && (
          <Badge variant="warning">
            <Lock /> Locked
          </Badge>
        )}
        {account.mustChangePassword && <Badge variant="muted">Must change password</Badge>}
        {isSelf && <Badge variant="solid">You</Badge>}
      </div>

      <div className="grid gap-1.5">
        <span className="text-sm font-semibold">Role</span>
        {isSelf ? (
          <p className="text-sm text-subtle">
            {ROLE_INFO[account.role].label} — you can&apos;t change your own role.
          </p>
        ) : (
          <RoleSelector account={account} disabled={!account.isActive} />
        )}
      </div>

      <dl className="surface-muted grid grid-cols-2 gap-x-4 gap-y-3 rounded-lg p-4 text-sm">
        <div className="grid gap-0.5">
          <dt className="text-xs text-subtle">Last sign-in</dt>
          <dd className="font-medium">{account.lastLoginAt ? formatDateTime(account.lastLoginAt) : "Never"}</dd>
        </div>
        <div className="grid gap-0.5">
          <dt className="text-xs text-subtle">Signed-in devices</dt>
          <dd className="font-medium">{activeSessions}</dd>
        </div>
        <div className="grid gap-0.5">
          <dt className="text-xs text-subtle">Password changed</dt>
          <dd className="font-medium">{account.passwordChangedAt ? formatDateTime(account.passwordChangedAt) : "Not yet"}</dd>
        </div>
        <div className="grid gap-0.5">
          <dt className="text-xs text-subtle">Failed attempts</dt>
          <dd className="font-medium">
            {locked ? `Locked until ${formatDateTime(account.lockedUntil)}` : account.failedLoginAttempts}
          </dd>
        </div>
      </dl>

      <div className="flex flex-wrap gap-2">
        {locked && (
          <ActionButton action={unlockAccount.bind(null, account.id)}>
            <LockOpen /> Unlock
          </ActionButton>
        )}
        {!isSelf && (
          <ActionButton
            action={resetPassword.bind(null, account.id)}
            confirm={{
              title: "Reset password?",
              description: `${employeeName} will be signed out of every device and must sign in with a new temporary password.`,
              confirmLabel: "Reset password",
            }}
          >
            <KeyRound /> Reset password
          </ActionButton>
        )}
        {activeSessions > 0 && (
          <ActionButton
            action={revokeAllSessions.bind(null, account.id)}
            confirm={{
              title: "Sign out all devices?",
              description: isSelf
                ? "All your other devices will be signed out. This device stays signed in."
                : `${employeeName} will be signed out on every phone and computer.`,
              confirmLabel: "Sign out devices",
            }}
          >
            <LogOut /> Sign out devices
          </ActionButton>
        )}
        {!isSelf &&
          (account.isActive ? (
            <ActionButton
              variant="destructive-outline"
              action={setAccountActive.bind(null, account.id, false)}
              confirm={{
                title: "Disable this login?",
                description: `${employeeName} will be signed out immediately and won't be able to sign in until the login is activated again.`,
                confirmLabel: "Disable login",
                destructive: true,
              }}
            >
              <PowerOff /> Disable login
            </ActionButton>
          ) : (
            <ActionButton action={setAccountActive.bind(null, account.id, true)}>
              <Power /> Activate login
            </ActionButton>
          ))}
      </div>
    </div>
  );
}
