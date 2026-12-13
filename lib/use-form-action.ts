"use client";

import { useActionState } from "react";
import { initialFormState, type FormState } from "@/lib/validation";

/**
 * `useActionState` for forms that echo submitted values back on error.
 *
 * React resets a form after its action finishes, and that reset does not restore <select>
 * (or checkbox) values from the new `defaultValue`s — dropdowns go blank after an error.
 * The returned `formKey` changes after every submission; put it on the <form> so it remounts
 * with the echoed values.
 */
export function useFormAction(action: (state: FormState, formData: FormData) => Promise<FormState>) {
  const [result, formAction, pending] = useActionState(
    async (prev: { state: FormState; key: number }, formData: FormData) => ({
      state: await action(prev.state, formData),
      key: prev.key + 1,
    }),
    { state: initialFormState, key: 0 },
  );
  return [result.state, formAction, pending, result.key] as const;
}
