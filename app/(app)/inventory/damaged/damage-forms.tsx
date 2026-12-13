"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { Camera, LoaderCircle, PackageMinus, RotateCcw, Search, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { SubmitButton } from "@/components/ui/submit-button";
import type { PickerProduct } from "@/lib/data/inventory";
import { formatQty } from "@/lib/products";
import { resizeImage } from "@/lib/resize-image";
import { initialFormState } from "@/lib/validation";
import { findInventoryProduct, searchInventoryProducts } from "../actions";
import { disposeDamaged, recordDamage, restoreDamaged } from "./actions";

/** Record damage: product picker + quantity + reason + optional photo (resized before upload). */
export function RecordDamageForm() {
  const [product, setProduct] = useState<PickerProduct | null>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PickerProduct[]>([]);
  const [searching, startSearch] = useTransition();
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const photoRef = useRef<HTMLInputElement>(null);
  const [state, dispatch, pending] = useActionState(recordDamage, initialFormState);
  const [, startSubmit] = useTransition();
  const errors = state.fieldErrors ?? {};

  useEffect(() => {
    if (query.trim().length < 2 || product) return;
    const t = setTimeout(() => startSearch(async () => setResults(await searchInventoryProducts(query))), 250);
    return () => clearTimeout(t);
  }, [query, product]);

  // Clear the form once per successful save (state adjusted during render, not in an effect).
  const [handled, setHandled] = useState(state);
  if (state !== handled) {
    setHandled(state);
    if (state.status === "success") {
      setProduct(null);
      setQuantity("");
      setReason("");
      setPhoto(null);
      setQuery("");
    }
  }
  useEffect(() => {
    if (state.status === "success" && state.message) toast.success(state.message);
  }, [state]);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData();
    fd.set("productId", product?.id ?? "");
    fd.set("quantity", quantity);
    fd.set("reason", reason);
    if (photo) {
      try {
        const blob = await resizeImage(photo);
        fd.set("photo", blob, blob.type === "image/webp" ? "damage.webp" : "damage.jpg");
      } catch {
        return void toast.error("That photo can't be read. Try another one.");
      }
    }
    startSubmit(() => dispatch(fd));
  }

  async function onScanKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (results.length === 1) return pick(results[0]);
    const found = await findInventoryProduct(query);
    if (found) pick(found);
    else toast.error(`No active product with barcode or SKU “${query}”.`);
  }

  function pick(p: PickerProduct) {
    setProduct(p);
    setResults([]);
    setQuery("");
  }

  return (
    <Card className="animate-in">
      <CardHeader>
        <CardTitle>Record damage</CardTitle>
        <CardDescription>Broken, leaking or spoiled items leave sellable stock straight away and wait in damaged stock until written off.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="grid gap-4" noValidate>
          {state.status === "error" && state.message && !state.fieldErrors && <Alert variant="error">{state.message}</Alert>}
          <Field id="dmg-product" label="Product" error={errors.productId} required>
            {product ? (
              <div className="surface-muted flex items-center justify-between gap-2 rounded-lg px-4 py-2.5">
                <span className="grid min-w-0">
                  <span className="truncate text-sm font-semibold">{product.name}</span>
                  <span className="text-xs text-subtle">On hand {formatQty(product.onHand, product.unit)}</span>
                </span>
                <Button variant="ghost" size="icon-sm" onClick={() => setProduct(null)} aria-label="Change product">
                  <X />
                </Button>
              </div>
            ) : (
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-subtle" aria-hidden />
                <Input
                  id="dmg-product"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    if (e.target.value.trim().length < 2) setResults([]);
                  }}
                  onKeyDown={onScanKey}
                  placeholder="Scan or search a product"
                  autoComplete="off"
                  className="pl-11"
                  aria-invalid={!!errors.productId}
                />
                {searching && <LoaderCircle className="absolute top-1/2 right-4 size-4 -translate-y-1/2 animate-spin text-subtle" />}
                {results.length > 0 && (
                  <ul className="surface-raised absolute inset-x-0 top-full z-20 mt-2 grid max-h-64 overflow-y-auto rounded-lg p-1.5">
                    {results.map((r) => (
                      <li key={r.id}>
                        <button type="button" onClick={() => pick(r)} className="flex w-full justify-between gap-2 rounded-xl px-3 py-2 text-left text-sm hover:bg-accent">
                          <span className="truncate font-medium">{r.name}</span>
                          <span className="shrink-0 text-xs text-subtle">{formatQty(r.onHand, r.unit)}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </Field>
          <Field id="dmg-qty" label={`Quantity damaged${product ? ` (${product.unit})` : ""}`} error={errors.quantity} required>
            <Input id="dmg-qty" value={quantity} onChange={(e) => setQuantity(e.target.value)} inputMode="decimal" aria-invalid={!!errors.quantity} />
          </Field>
          <Field id="dmg-reason" label="What happened?" error={errors.reason} required>
            <Textarea id="dmg-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={500} placeholder="e.g. Carton crushed during unloading" aria-invalid={!!errors.reason} />
          </Field>
          <Field id="dmg-photo" label="Photo" error={errors.photo} hint="Optional — useful for supplier claims">
            <input ref={photoRef} id="dmg-photo" type="file" accept="image/*" className="sr-only" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} />
            <div className="flex items-center gap-2">
              <Button variant="outline" onClick={() => photoRef.current?.click()}>
                <Camera /> {photo ? "Change photo" : "Add photo"}
              </Button>
              {photo && <span className="truncate text-xs text-subtle">{photo.name}</span>}
            </div>
          </Field>
          <SubmitButton variant="destructive" pending={pending} pendingText="Saving…" className="justify-self-start">
            <PackageMinus /> Move to damaged stock
          </SubmitButton>
        </form>
      </CardContent>
    </Card>
  );
}

/** Write-off / restore buttons for one product's damaged stock (needs approval rights). */
export function DamagedActions({ productId, productName, damaged, unit }: { productId: string; productName: string; damaged: number; unit: string }) {
  const [mode, setMode] = useState<"dispose" | "restore" | null>(null);
  const [quantity, setQuantity] = useState(String(damaged));
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();

  function submit() {
    start(async () => {
      const result = mode === "dispose" ? await disposeDamaged(productId, quantity, note) : await restoreDamaged(productId, quantity, note);
      if (result.status === "error") return void toast.error(result.message);
      toast.success(result.message);
      setMode(null);
      setNote("");
    });
  }

  return (
    <>
      <div className="flex justify-end gap-1.5">
        <Button variant="ghost" size="sm" onClick={() => { setQuantity(String(damaged)); setMode("restore"); }}>
          <RotateCcw /> Restore
        </Button>
        <Button variant="destructive-outline" size="sm" onClick={() => { setQuantity(String(damaged)); setMode("dispose"); }}>
          <Trash2 /> Write off
        </Button>
      </div>
      <Dialog
        open={mode !== null}
        onClose={() => !pending && setMode(null)}
        title={mode === "dispose" ? `Write off damaged “${productName}”` : `Restore “${productName}” to sellable stock`}
        description={
          mode === "dispose"
            ? "Use when damaged items are destroyed or returned to the supplier. This removes them from the books."
            : "Use when items were wrongly marked damaged or have been repaired."
        }
      >
        <div className="grid gap-4">
          <Field id={`dq-${productId}`} label={`Quantity (max ${formatQty(damaged, unit)})`}>
            <Input id={`dq-${productId}`} value={quantity} onChange={(e) => setQuantity(e.target.value)} inputMode="decimal" />
          </Field>
          <Field id={`dn-${productId}`} label="Note" hint="Required">
            <Textarea id={`dn-${productId}`} value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={500} placeholder={mode === "dispose" ? "e.g. Returned to supplier, credit note CN-221" : "e.g. Re-packed, fit for sale"} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setMode(null)} disabled={pending}>
              Cancel
            </Button>
            <Button variant={mode === "dispose" ? "destructive" : "primary"} onClick={submit} disabled={pending}>
              {pending && <LoaderCircle className="animate-spin" />}
              {mode === "dispose" ? "Write off" : "Restore"}
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
