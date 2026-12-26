import { z } from "zod";
import { ROLES } from "@/lib/auth/permissions";
import { barcodeError, parseMoney, UNIT_VALUES } from "@/lib/products";
import { isValidPhone, normalizePhone } from "@/lib/phone";
import { MEMBER_ROLES, normalizeRegistration, VEHICLE_TYPE_VALUES } from "@/lib/delivery-labels";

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
  "Outlet Employee",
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

/* ------------------------------------------------------------------ */
/* Part 2 — products & categories                                      */
/* ------------------------------------------------------------------ */

const moneyField = (label: string, opts: { required?: boolean; allowZero?: boolean } = {}) =>
  z
    .string()
    .trim()
    .transform((v, ctx) => {
      if (v === "") {
        if (opts.required) ctx.addIssue({ code: "custom", message: `Enter the ${label}` });
        return null;
      }
      const n = parseMoney(v);
      if (Number.isNaN(n)) {
        ctx.addIssue({ code: "custom", message: "Enter an amount like 1250 or 1250.50" });
        return z.NEVER;
      }
      if (n > 99_999_999.99) {
        ctx.addIssue({ code: "custom", message: "Amount is too large" });
        return z.NEVER;
      }
      if (n === 0 && !opts.allowZero) {
        ctx.addIssue({ code: "custom", message: `The ${label} must be more than zero` });
        return z.NEVER;
      }
      return n;
    });

const wholeNumber = (label: string, min: number, max: number) =>
  z
    .string()
    .trim()
    .transform((v, ctx) => {
      const n = v === "" ? min : Number(v);
      if (!Number.isInteger(n) || n < min || n > max) {
        ctx.addIssue({ code: "custom", message: `${label} must be a whole number from ${min} to ${max.toLocaleString("en")}` });
        return z.NEVER;
      }
      return n;
    });

export const productSchema = z
  .object({
    name: z.string().trim().min(2, "Enter the product name").max(160, "160 characters or fewer"),
    sku: z
      .string()
      .trim()
      .toUpperCase()
      .transform((v) => (v === "" ? null : v))
      .nullable()
      .refine((v) => v === null || /^[A-Z0-9][A-Z0-9._-]{1,39}$/.test(v), "2–40 letters, digits, dot, dash or underscore"),
    barcode: z
      .string()
      .trim()
      .transform((v) => (v === "" ? null : v))
      .nullable()
      .superRefine((v, ctx) => {
        const error = v === null ? null : barcodeError(v);
        if (error) ctx.addIssue({ code: "custom", message: error });
      }),
    categoryId: z.uuid("Choose a category"),
    unit: z.enum(UNIT_VALUES, { error: "Choose a unit" }),
    packSize: wholeNumber("Pack size", 1, 10_000),
    costPrice: moneyField("cost price", { allowZero: true }),
    sellingPrice: moneyField("selling price", { required: true }),
    minSellingPrice: moneyField("minimum price"),
    taxable: z.boolean(),
    reorderLevel: wholeNumber("Reorder level", 0, 1_000_000),
    description: optionalText(2000),
    priceReason: optionalText(200),
  })
  .superRefine((d, ctx) => {
    if (d.minSellingPrice != null && d.sellingPrice != null && d.minSellingPrice > d.sellingPrice) {
      ctx.addIssue({ code: "custom", path: ["minSellingPrice"], message: "Can't be higher than the selling price" });
    }
  });

export type ProductInput = z.infer<typeof productSchema>;

export const categorySchema = z.object({
  name: z.string().trim().min(2, "Enter a name").max(80, "80 characters or fewer"),
  /** Main category name, typed or picked. Empty = top-level; an unknown name creates that main category. */
  parent: z
    .string()
    .trim()
    .max(80, "80 characters or fewer")
    .refine((v) => v === "" || v.length >= 2, "Enter at least 2 characters, or leave empty"),
  description: optionalText(300),
});

/* ------------------------------------------------------------------ */
/* Part 3 — inventory                                                  */
/* ------------------------------------------------------------------ */

export const receiptHeaderSchema = z.object({
  supplierName: z.string().trim().min(2, "Enter the supplier name").max(120, "120 characters or fewer"),
  supplierReference: optionalText(60),
  receivedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Enter the date the goods arrived"),
  notes: optionalText(1000),
});

/* ------------------------------------------------------------------ */
/* Part 4 — customers, areas & orders                                  */
/* ------------------------------------------------------------------ */

const lkPhone = (label: string, required: boolean) =>
  z
    .string()
    .trim()
    .transform((v, ctx) => {
      if (v === "") {
        if (required) ctx.addIssue({ code: "custom", message: `Enter the ${label}` });
        return null;
      }
      const n = normalizePhone(v);
      if (!isValidPhone(n)) {
        ctx.addIssue({ code: "custom", message: "Enter a 10-digit number like 0771234567" });
        return z.NEVER;
      }
      return n;
    });

const optionalUuid = (message: string) =>
  z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .refine((v) => v === null || z.uuid().safeParse(v).success, message);

export const customerSchema = z.object({
  name: z.string().trim().min(2, "Enter the customer's name").max(120, "120 characters or fewer"),
  businessName: optionalText(120),
  phone: lkPhone("phone number", true),
  phone2: lkPhone("second phone", false),
  nic: z
    .string()
    .trim()
    .transform((v) => v.replace(/\s+/g, "").toUpperCase())
    .refine((v) => v === "" || /^(\d{9}[VX]|\d{12})$/.test(v), "Enter a valid NIC: 9 digits and V (e.g. 901234567V) or 12 digits")
    .transform((v) => (v === "" ? null : v))
    .optional()
    .transform((v) => v ?? null),
  address: optionalText(300),
  areaId: optionalUuid("Choose a valid area"),
  type: z.enum(["retail", "wholesale"], { error: "Choose a customer type" }),
  creditLimit: moneyField("credit limit", { allowZero: true }),
  notes: optionalText(1000),
});

export type CustomerInput = z.infer<typeof customerSchema>;

export const areaSchema = z.object({
  name: z.string().trim().min(2, "Enter a name").max(80, "80 characters or fewer"),
  description: optionalText(300),
});

export const routeSchema = z.object({
  code: z
    .string()
    .trim()
    .min(1, "Enter a route number")
    .max(20, "20 characters or fewer")
    .regex(/^[A-Za-z0-9][A-Za-z0-9 ._/-]*$/, "Letters, numbers, spaces and - . _ / only"),
  name: z.string().trim().min(2, "Enter a route name").max(80, "80 characters or fewer"),
  description: optionalText(300),
  visitDates: z
    .array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose valid dates"))
    .max(730, "Up to 730 visit dates per route — remove some old ones"),
});

export type RouteInput = z.infer<typeof routeSchema>;

export const orderHeaderSchema = z.object({
  customerId: z.uuid("Choose a customer"),
  deliveryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a delivery date"),
  deliveryAddress: z.string().trim().min(5, "Enter the delivery address").max(300, "300 characters or fewer"),
  areaId: optionalUuid("Choose a valid area"),
  contactPhone: lkPhone("contact phone", true),
  notes: optionalText(1000),
  orderDiscount: moneyField("order discount", { allowZero: true }),
});

/* ------------------------------------------------------------------ */
/* Part 5 — vehicles, teams & deliveries                               */
/* ------------------------------------------------------------------ */

const optionalDate = z
  .string()
  .trim()
  .transform((v) => (v === "" ? null : v))
  .nullable()
  .refine((v) => v === null || /^\d{4}-\d{2}-\d{2}$/.test(v), "Enter a valid date");

export const vehicleSchema = z.object({
  registrationNo: z
    .string()
    .transform(normalizeRegistration)
    .refine((v) => /^[A-Z0-9][A-Z0-9 -]{2,14}[A-Z0-9]$/.test(v), "Enter the number plate, e.g. WP CAB-1234 or 251-4567"),
  type: z.enum(VEHICLE_TYPE_VALUES, { error: "Choose the vehicle type" }),
  makeModel: optionalText(80),
  capacityKg: z
    .string()
    .trim()
    .transform((v, ctx) => {
      if (v === "") return null;
      const n = Number(v.replace(/,/g, ""));
      if (!Number.isInteger(n) || n < 1 || n > 100_000) {
        ctx.addIssue({ code: "custom", message: "Enter the load capacity in kg (whole number)" });
        return z.NEVER;
      }
      return n;
    }),
  insuranceExpiry: optionalDate,
  licenceExpiry: optionalDate,
  notes: optionalText(1000),
});

export type VehicleInput = z.infer<typeof vehicleSchema>;

export const teamSchema = z.object({
  name: z.string().trim().min(2, "Enter the team name").max(60, "60 characters or fewer"),
  leaderId: z.uuid("Choose the team leader"),
  vehicleId: optionalUuid("Choose a valid vehicle"),
  notes: optionalText(1000),
  members: z
    .array(z.object({ employeeId: z.uuid(), role: z.enum(MEMBER_ROLES) }))
    .max(20, "A team can have at most 20 members"),
  areaIds: z.array(z.uuid()).max(100),
});

export type TeamInput = z.infer<typeof teamSchema>;

/* ---------------- Trip expenses (add-on) ---------------- */

export const tripExpenseSchema = z
  .object({
    category: z.enum(["food", "fuel", "other"], { error: "Choose food, fuel or other" }),
    description: optionalText(200),
    amount: moneyField("amount", { required: true }),
  })
  .refine((v) => v.category !== "other" || !!v.description, { path: ["description"], message: "Say what the expense was" });

export type TripExpenseInput = z.infer<typeof tripExpenseSchema>;
