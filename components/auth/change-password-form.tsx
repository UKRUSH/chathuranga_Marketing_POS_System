"use client";

import { useActionState, useEffect, useRef } from "react";
import { KeyRound } from "lucide-react";
import { toast } from "sonner";
import { changePassword } from "@/app/actions/auth";
import { Alert } from "@/components/ui/alert";
import { Field } from "@/components/ui/field";
import { PasswordInput } from "@/components/ui/password-input";
import { SubmitButton } from "@/components/ui/submit-button";
import { initialFormState } from "@/lib/validation";

export function ChangePasswordForm({ submitLabel = "Change password" }: { submitLabel?: string }) {
  const [state, action, pending] = useActionState(changePassword, initialFormState);
  const errors = state.fieldErrors ?? {};
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.status === "success" && state.message) {
      toast.success(state.message);
      formRef.current?.reset();
    }
  }, [state]);

  return (
    <form ref={formRef} action={action} className="grid gap-5" noValidate>
      {state.status === "error" && state.message && !state.fieldErrors && <Alert variant="error">{state.message}</Alert>}

      <Field id="currentPassword" label="Current password" error={errors.currentPassword} required>
        <PasswordInput
          id="currentPassword"
          name="currentPassword"
          autoComplete="current-password"
          required
          aria-invalid={!!errors.currentPassword}
        />
      </Field>
      <Field
        id="newPassword"
        label="New password"
        error={errors.newPassword}
        hint="At least 8 characters with a letter and a number."
        required
      >
        <PasswordInput id="newPassword" name="newPassword" autoComplete="new-password" required aria-invalid={!!errors.newPassword} />
      </Field>
      <Field id="confirmPassword" label="Confirm new password" error={errors.confirmPassword} required>
        <PasswordInput
          id="confirmPassword"
          name="confirmPassword"
          autoComplete="new-password"
          required
          aria-invalid={!!errors.confirmPassword}
        />
      </Field>

      <SubmitButton pending={pending} pendingText="Saving…" className="w-full sm:w-auto sm:justify-self-start">
        <KeyRound /> {submitLabel}
      </SubmitButton>
    </form>
  );
}
