"use client";

import { useActionState } from "react";
import { LogIn } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { SubmitButton } from "@/components/ui/submit-button";
import { initialFormState } from "@/lib/validation";
import { login } from "./actions";

export function LoginForm({ from }: { from: string }) {
  const [state, action, pending] = useActionState(login, initialFormState);
  const errors = state.fieldErrors ?? {};

  return (
    <form action={action} className="grid gap-5" noValidate>
      <input type="hidden" name="from" value={from} />
      {state.status === "error" && state.message && !state.fieldErrors && <Alert variant="error">{state.message}</Alert>}

      <Field id="username" label="Username" error={errors.username}>
        <Input
          id="username"
          name="username"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          autoFocus
          required
          defaultValue={state.values?.username}
          aria-invalid={!!errors.username}
          aria-describedby={errors.username ? "username-error" : undefined}
        />
      </Field>

      <Field id="password" label="Password" error={errors.password}>
        <PasswordInput
          id="password"
          name="password"
          autoComplete="current-password"
          required
          aria-invalid={!!errors.password}
          aria-describedby={errors.password ? "password-error" : undefined}
        />
      </Field>

      <SubmitButton size="lg" pending={pending} pendingText="Signing in…" className="mt-1 w-full">
        <LogIn /> Sign in
      </SubmitButton>

      <p className="text-center text-xs text-subtle">
        Forgot your password? Ask an administrator to reset it.
      </p>
    </form>
  );
}
