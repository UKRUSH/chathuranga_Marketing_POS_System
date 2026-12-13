import { z } from "zod";
import { ROLES } from "@/lib/auth/permissions";

/** Shape every form action returns to `useActionState`. */
export type FormState = {
  status: "idle" | "success" | "error";
  message?: string;
  fieldErrors?: Record<string, string[] | undefined>;
  /** Submitted values echoed back so the form keeps them after an error. */
  values?: Record<string, string>;
  /** Extra result data, e.g. a generated temporary password to show once. */
  data?: Record<string, string>;
};

export const initialFormState: FormState = { status: "idle" };

export function formValues(formData: FormData, omit: string[] = []): Record<string, string> {
  const values: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string" && !key.startsWith("$") && !omit.includes(key)) values[key] = value;
  }
  return values;
}

export function validationError(error: z.ZodError, values?: Record<string, string>): FormState {
  return {
    status: "error",
    message: "Please fix the highlighted fields.",
    fieldErrors: z.flattenError(error).fieldErrors as Record<string, string[]>,
    values,
  };
}

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Must be ${max} characters or fewer`)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional()
    .transform((v) => v ?? null);

export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, "At least 3 characters")
  .max(32, "32 characters or fewer")
  .regex(/^[a-z0-9._-]+$/, "Use letters, numbers, dot, dash or underscore only");

export const passwordSchema = z
  .string()
  .min(8, "At least 8 characters")
  .max(128, "128 characters or fewer")
  .regex(/[A-Za-z]/, "Include at least one letter")
  .regex(/[0-9]/, "Include at least one number");

export const loginSchema = z.object({
  username: z.string().trim().toLowerCase().min(1, "Enter your username"),
  password: z.string().min(1, "Enter your password"),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Enter your current password"),
    newPassword: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((d) => d.newPassword === d.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match",
  })
  .refine((d) => d.newPassword !== d.currentPassword, {
    path: ["newPassword"],
    message: "Choose a password different from the current one",
  });

/** Sri Lankan NIC: old format 9 digits + V/X, or new 12-digit format. */
const nicSchema = z
  .string()
  .trim()
  .toUpperCase()
  .transform((v) => (v === "" ? null : v))
  .nullable()
  .refine((v) => v === null || /^(\d{9}[VX]|\d{12})$/.test(v), "Enter a valid NIC (e.g. 199012345678 or 901234567V)");

const phoneSchema = z
  .string()
  .trim()
  .transform((v) => v.replace(/[\s-]/g, ""))
  .refine((v) => /^(\+94|0)\d{9}$/.test(v), "Enter a valid phone number (e.g. 0771234567)");

export const DESIGNATIONS = [
  "Administrator",
  "Office Staff",
  "Call Center Agent",
  "Inventory Manager",
  "Store Keeper",
  "Team Leader",
  "Sales Representative",
  "Driver",
  "Helper",
] as const;

export const employeeSchema = z.object({
  fullName: z.string().trim().min(2, "Enter the full name").max(120, "120 characters or fewer"),
  nic: nicSchema,
  phone: phoneSchema,
  email: z
    .string()
    .trim()
    .toLowerCase()
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .refine((v) => v === null || z.email().safeParse(v).success, "Enter a valid email address"),
  address: optionalText(300),
  designation: z.string().trim().min(2, "Choose or type a designation").max(60, "60 characters or fewer"),
  joinedOn: z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .refine((v) => v === null || /^\d{4}-\d{2}-\d{2}$/.test(v), "Enter a valid date"),
  notes: optionalText(1000),
});

export type EmployeeInput = z.infer<typeof employeeSchema>;

export const createAccountSchema = z.object({
  username: usernameSchema,
  role: z.enum(ROLES, { error: "Choose a role" }),
});

export const roleSchema = z.enum(ROLES, { error: "Choose a role" });
