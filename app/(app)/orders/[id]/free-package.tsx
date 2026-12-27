"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Gift, LoaderCircle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { formatMoney } from "@/lib/format";
import { giveFreePackage } from "../actions";

type Pack = { id: string; version: string; name: string; total: number; difference: number };

/** End-of-plan free package: keep the sample, or send a new package worth at least the sample. */
export function FreePackageForm({ orderId, sample, sampleValue, packages }: { orderId: string; sample: { id: string; number: number; status: string; packageName: string }; sampleValue: number; packages: Pack[] }) {
  const holding = sample.status === "issued";
  const [mode, setMode] = useState<"keep" | "send">(holding ? "keep" : "send");
  const [key, setKey] = useState("");
  const [pending, start] = useTransition();
  const chosen = packages.find((p) => p.id + ":" + p.version === key);
  const allowed = (p: Pack) => p.total + 0.005 >= sampleValue;

  function submit() {
    if (mode === "send" && !chosen) return void toast.error("Select the package to send.");
    const text =
      mode === "keep"
        ? `Give SMP-${sample.number} to the customer as the free package?`
        : `${holding ? `Return SMP-${sample.number} to stock and send` : "Send"} ${chosen!.name}?${chosen!.difference > 0 ? ` The customer pays ${formatMoney(chosen!.difference)}.` : " No charge."}`;
    if (!window.confirm(text)) return;
    start(async () => {
      const result = await giveFreePackage(orderId, mode === "keep" ? { mode } : { mode, packageId: chosen!.id, version: chosen!.version, difference: chosen!.difference });
      if (result.status === "error") toast.error(result.message);
      else toast.success(result.message);
    });
  }

  return (
    <div className="grid gap-4 text-sm">
      <div className="grid gap-2">
        {holding && (
          <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-border p-3 has-[:checked]:border-primary has-[:checked]:bg-primary/5">
            <input type="radio" name="free-mode" className="mt-1" checked={mode === "keep"} onChange={() => setMode("keep")} />
            <span className="grid">
              <strong>Keep the sample as the free package</strong>
              <span className="text-subtle">The customer keeps SMP-{sample.number} ({sample.packageName}). Nothing is delivered.</span>
            </span>
          </label>
        )}
        <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-border p-3 has-[:checked]:border-primary has-[:checked]:bg-primary/5">
          <input type="radio" name="free-mode" className="mt-1" checked={mode === "send"} onChange={() => setMode("send")} />
          <span className="grid">
            <strong>{holding ? "Return the sample and send a new package" : "Send a new package"}</strong>
            <span className="text-subtle">
              {holding ? "The sample comes back to stock. " : ""}Free up to the sample&apos;s value ({formatMoney(sampleValue)}). A higher-priced package is allowed; the customer pays the difference. Lower-priced packages can&apos;t be chosen.
            </span>
          </span>
        </label>
      </div>

      {mode === "send" && (
        <div className="grid gap-3">
          <Select value={key} onChange={(e) => setKey(e.target.value)} aria-label="Package to send">
            <option value="">Select package</option>
            {packages.map((p) => (
              <option key={p.id} value={p.id + ":" + p.version} disabled={!allowed(p)}>
                {p.name} · {formatMoney(p.total)}
                {!allowed(p) ? " — lower than the sample" : p.difference > 0 ? ` — pay ${formatMoney(p.difference)}` : " — free"}
              </option>
            ))}
          </Select>
          {packages.length === 0 && <p className="text-subtle">No packages yet. Create one in <Link className="text-primary" href="/inventory/packege">Inventory → Packages</Link>.</p>}
          <dl className="grid grid-cols-3 gap-2 rounded-lg bg-[var(--surface-muted-bg)] p-3 text-center">
            <div><dt className="text-xs text-subtle">Sample value</dt><dd className="font-semibold tabular-nums">{formatMoney(sampleValue)}</dd></div>
            <div><dt className="text-xs text-subtle">Package price</dt><dd className="font-semibold tabular-nums">{chosen ? formatMoney(chosen.total) : "—"}</dd></div>
            <div><dt className="text-xs text-subtle">Customer pays</dt><dd className="font-bold tabular-nums text-primary">{chosen ? formatMoney(chosen.difference) : "—"}</dd></div>
          </dl>
        </div>
      )}

      <div className="flex justify-end">
        <Button onClick={submit} disabled={pending || (mode === "send" && !chosen)}>
          {pending ? <LoaderCircle className="animate-spin" /> : <Gift />} {mode === "keep" ? "Give sample free" : "Create free package order"}
        </Button>
      </div>
    </div>
  );
}
