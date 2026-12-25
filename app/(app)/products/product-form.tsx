"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { Barcode, LoaderCircle, Save, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardFooter } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import { formatMoney } from "@/lib/format";
import { allowsFraction, formatQty, parseMoney, parseQuantity, UNITS } from "@/lib/products";
import { tracksUnitBarcodes } from "@/lib/unit-barcodes";
import { cn } from "@/lib/utils";
import type { FormState } from "@/lib/validation";
import { useFormAction } from "@/lib/use-form-action";
import { EMPTY_PRODUCT, type ProductFormValues } from "./form-values";
import { generateBarcode } from "./actions";

function Margin({ cost, price }: { cost: string; price: string }) {
  const c = parseMoney(cost || "0");
  const p = parseMoney(price);
  if (Number.isNaN(c) || Number.isNaN(p) || p <= 0) return null;
  const profit = p - c;
  const pct = (profit / p) * 100;
  return (
    <p className={cn("text-xs font-semibold", profit < 0 ? "text-destructive" : "text-success")} aria-live="polite">
      {profit < 0 ? "Loss" : "Margin"} {formatMoney(Math.abs(profit))} per unit ({pct.toFixed(1)}%)
    </p>
  );
}

export function ProductForm({
  action,
  defaults = EMPTY_PRODUCT,
  categories,
  submitLabel,
  cancelHref,
  isEdit,
  canReceiveStock,
}: {
  action: (state: FormState, formData: FormData) => Promise<FormState>;
  defaults?: ProductFormValues;
  categories: { id: string; label: string }[];
  submitLabel: string;
  cancelHref: string;
  isEdit?: boolean;
  /** New products only: show the opening-stock fields (needs inventory.manage). */
  canReceiveStock?: boolean;
}) {
  const [state, formAction, pending, formKey] = useFormAction(action);
  const errors = state.fieldErrors ?? {};
  const v = (key: Exclude<keyof ProductFormValues, "taxable">) => state.values?.[key] ?? defaults[key];
  const invalid = (key: string) => ({
    "aria-invalid": !!errors[key],
    "aria-describedby": errors[key] ? `${key}-error` : undefined,
  });

  const [cost, setCost] = useState(v("costPrice"));
  const [price, setPrice] = useState(v("sellingPrice"));
  const [minPrice, setMinPrice] = useState(v("minSellingPrice"));
  const priceChanged =
    isEdit && (cost !== defaults.costPrice || price !== defaults.sellingPrice || minPrice !== defaults.minSellingPrice);

  const [unit, setUnit] = useState(v("unit"));
  const [openingQty, setOpeningQty] = useState(state.values?.openingQuantity ?? "");

  const barcodeRef = useRef<HTMLInputElement>(null);
  const [generating, startGenerating] = useTransition();
  function onGenerate() {
    startGenerating(async () => {
      const result = await generateBarcode();
      if (!result.ok) return void toast.error(result.error);
      if (barcodeRef.current) barcodeRef.current.value = result.barcode;
      toast.success(`In-store barcode ${result.barcode} assigned. Print labels after saving.`);
    });
  }

  return (
    <form key={formKey} action={formAction} noValidate>
      <Card className="animate-in">
        <CardContent className="grid gap-8">
          {state.status === "error" && state.message && <Alert variant="error">{state.message}</Alert>}

          <fieldset className="grid gap-5">
            <legend className="mb-4 text-sm font-bold tracking-wide text-primary uppercase">Product</legend>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field id="name" label="Product name" error={errors.name} required className="sm:col-span-2">
                <Input id="name" name="name" defaultValue={v("name")} required {...invalid("name")} />
              </Field>
              <Field id="categoryId" label="Category" error={errors.categoryId} required>
                <Select id="categoryId" name="categoryId" defaultValue={v("categoryId")} required {...invalid("categoryId")}>
                  <option value="" disabled>
                    Choose a category…
                  </option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </Select>
              </Field>
              <div className="grid grid-cols-[1fr_7rem] gap-3">
                <Field id="unit" label="Selling unit" error={errors.unit} required>
                  <Select id="unit" name="unit" defaultValue={v("unit")} onChange={(e) => setUnit(e.target.value)} {...invalid("unit")}>
                    {UNITS.map((u) => (
                      <option key={u.value} value={u.value}>
                        {u.label}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field id="packSize" label="Per pack" error={errors.packSize}>
                  <Input id="packSize" name="packSize" type="number" inputMode="numeric" min={1} defaultValue={v("packSize")} {...invalid("packSize")} />
                </Field>
              </div>
            </div>
          </fieldset>

          <fieldset className="grid gap-5">
            <legend className="mb-4 text-sm font-bold tracking-wide text-primary uppercase">Codes</legend>
            <div className="grid gap-5 sm:grid-cols-2">
              <Field id="sku" label="SKU" error={errors.sku} hint={isEdit ? "Your internal product code" : "Leave empty to auto-generate (PRD-00001…)"}>
                <Input id="sku" name="sku" defaultValue={v("sku")} autoCapitalize="characters" spellCheck={false} className="font-mono uppercase" {...invalid("sku")} />
              </Field>
              <Field id="barcode" label="Barcode" error={errors.barcode} hint="Scan the pack, type it, or generate an in-store code">
                <div className="flex gap-2">
                  <Input ref={barcodeRef} id="barcode" name="barcode" defaultValue={v("barcode")} spellCheck={false} autoComplete="off" className="font-mono" {...invalid("barcode")} />
                  <Button variant="outline" onClick={onGenerate} disabled={generating} className="h-11 shrink-0" title="Generate an in-store barcode">
                    {generating ? <LoaderCircle className="animate-spin" /> : <Wand2 />}
                    <span className="hidden sm:inline">Generate</span>
                  </Button>
                </div>
              </Field>
            </div>
          </fieldset>

          <fieldset className="grid gap-5">
            <legend className="mb-4 text-sm font-bold tracking-wide text-primary uppercase">Pricing (LKR)</legend>
            <div className="grid gap-5 sm:grid-cols-3">
              <Field id="costPrice" label="Cost price" error={errors.costPrice} hint="What the business pays per unit">
                <Input id="costPrice" name="costPrice" inputMode="decimal" defaultValue={v("costPrice")} onChange={(e) => setCost(e.target.value)} placeholder="0.00" {...invalid("costPrice")} />
              </Field>
              <Field id="sellingPrice" label="Selling price" error={errors.sellingPrice} required>
                <Input id="sellingPrice" name="sellingPrice" inputMode="decimal" defaultValue={v("sellingPrice")} onChange={(e) => setPrice(e.target.value)} placeholder="0.00" required {...invalid("sellingPrice")} />
              </Field>
              <Field id="minSellingPrice" label="Lowest allowed price" error={errors.minSellingPrice} hint="Discounts can never go below this">
                <Input id="minSellingPrice" name="minSellingPrice" inputMode="decimal" defaultValue={v("minSellingPrice")} onChange={(e) => setMinPrice(e.target.value)} placeholder="Optional" {...invalid("minSellingPrice")} />
              </Field>
            </div>
            <Margin cost={cost} price={price} />
            {priceChanged && (
              <Field id="priceReason" label="Reason for the price change" hint="Saved in the price history (optional)">
                <Input id="priceReason" name="priceReason" defaultValue={state.values?.priceReason ?? ""} placeholder="e.g. Supplier price increase" maxLength={200} />
              </Field>
            )}
            <div className="grid gap-5 sm:grid-cols-2">
              <label className="surface-muted flex cursor-pointer items-start gap-3 rounded-lg p-4">
                <input type="checkbox" name="taxable" defaultChecked={state.values ? state.values.taxable === "on" : defaults.taxable} className="mt-0.5 size-4 accent-[var(--primary)]" />
                <span className="grid gap-0.5">
                  <span className="text-sm font-semibold">VAT applicable</span>
                  <span className="text-xs text-subtle">Tick if this product is charged VAT on invoices.</span>
                </span>
              </label>
              <Field id="reorderLevel" label="Low-stock alert level" error={errors.reorderLevel} hint="Warn when warehouse stock falls to this many units (used from Part 3)">
                <Input id="reorderLevel" name="reorderLevel" type="number" inputMode="numeric" min={0} defaultValue={v("reorderLevel")} {...invalid("reorderLevel")} />
              </Field>
            </div>
          </fieldset>

          {canReceiveStock && !isEdit && <OpeningStock unit={unit} quantity={openingQty} onQuantity={setOpeningQty} cost={cost} errors={errors} defaultCost={state.values?.openingUnitCost ?? ""} />}

          <Field id="description" label="Description" error={errors.description}>
            <Textarea id="description" name="description" rows={3} defaultValue={v("description")} placeholder="Size, flavour, brand, anything that helps staff pick the right item…" {...invalid("description")} />
          </Field>
        </CardContent>
        <CardFooter>
          <Link href={cancelHref} className={buttonVariants({ variant: "ghost" })}>
            Cancel
          </Link>
          <SubmitButton pending={pending} pendingText="Saving…">
            <Save /> {submitLabel}
          </SubmitButton>
        </CardFooter>
      </Card>
    </form>
  );
}

/** Stock already in the warehouse when the product is added. Posted as a GRN named "Opening stock". */
function OpeningStock({
  unit,
  quantity,
  onQuantity,
  cost,
  defaultCost,
  errors,
}: {
  unit: string;
  quantity: string;
  onQuantity: (v: string) => void;
  cost: string;
  defaultCost: string;
  errors: Record<string, string[] | undefined>;
}) {
  const qty = quantity.trim() ? parseQuantity(quantity, unit) : Number.NaN;
  const valid = !Number.isNaN(qty) && qty > 0;
  const labelled = tracksUnitBarcodes(unit);
  return (
    <fieldset className="grid gap-5">
      <legend className="mb-4 text-sm font-bold tracking-wide text-primary uppercase">Opening stock</legend>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field
          id="openingQuantity"
          label={`Quantity in stock now (${unit})`}
          error={errors.openingQuantity}
          hint="Leave empty to add stock later from Inventory › Goods received"
        >
          <Input
            id="openingQuantity"
            name="openingQuantity"
            inputMode={allowsFraction(unit) ? "decimal" : "numeric"}
            value={quantity}
            onChange={(e) => onQuantity(e.target.value)}
            placeholder="0"
            aria-invalid={!!errors.openingQuantity}
          />
        </Field>
        <Field id="openingUnitCost" label="Unit cost" error={errors.openingUnitCost} hint="Leave empty to use the cost price">
          <Input id="openingUnitCost" name="openingUnitCost" inputMode="decimal" defaultValue={defaultCost} placeholder={cost || "0.00"} aria-invalid={!!errors.openingUnitCost} />
        </Field>
      </div>
      {valid && (
        <p className="surface-muted flex items-start gap-3 rounded-lg p-4 text-sm" aria-live="polite">
          <Barcode className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
          {labelled ? (
            <span>
              <strong className="font-semibold">{qty.toLocaleString("en-US")} unit barcode{qty === 1 ? "" : "s"}</strong> will be made, one per unit, as a
              block of numbers no other product uses. You can print them on the next screen.
            </span>
          ) : (
            <span>
              {formatQty(qty, unit)} will be added. Products sold by {unit} are weighed or measured, so they don&apos;t get unit barcodes.
            </span>
          )}
        </p>
      )}
    </fieldset>
  );
}
