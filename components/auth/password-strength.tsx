"use client";

import { Check, X } from "lucide-react";
import { cn } from "@/lib/utils";

const LEVELS = [
  { label: "Too weak", tone: "bg-destructive", text: "text-destructive" },
  { label: "Weak", tone: "bg-destructive", text: "text-destructive" },
  { label: "Fair", tone: "bg-[var(--chart-3)]", text: "text-[color-mix(in_oklch,var(--chart-3)_45%,var(--foreground))]" },
  { label: "Good", tone: "bg-primary", text: "text-primary" },
  { label: "Strong", tone: "bg-[var(--chart-2)]", text: "text-[color-mix(in_oklch,var(--chart-4)_70%,var(--foreground))]" },
] as const;

/** 0–4. The rules the server enforces (8+, a letter, a number) are the floor for "Fair". */
export function passwordScore(pw: string): number {
  if (!pw) return 0;
  const rules = pw.length >= 8 && /[A-Za-z]/.test(pw) && /\d/.test(pw);
  if (!rules) return 1;
  let score = 2;
  if (pw.length >= 12) score++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw) && /[^A-Za-z0-9]/.test(pw)) score++;
  return Math.min(score, 4);
}

/** Live feedback under the new-password field: a 4-step meter and the rules, ticked as typed. */
export function PasswordStrength({ password, confirm }: { password: string; confirm: string }) {
  const score = passwordScore(password);
  const level = LEVELS[score];
  const rules = [
    { ok: password.length >= 8, text: "8+ characters" },
    { ok: /[A-Za-z]/.test(password), text: "A letter" },
    { ok: /\d/.test(password), text: "A number" },
    { ok: !!confirm && confirm === password, text: "Passwords match" },
  ];
  return (
    <div className="grid gap-2.5" aria-live="polite">
      <div className="flex items-center gap-3">
        <div className="grid flex-1 grid-cols-4 gap-1.5" aria-hidden>
          {[1, 2, 3, 4].map((step) => (
            <span key={step} className="h-1.5 overflow-hidden rounded-full bg-foreground/8">
              <span
                className={cn(
                  "block h-full origin-left rounded-full transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]",
                  level.tone,
                  score >= step ? "scale-x-100" : "scale-x-0",
                )}
              />
            </span>
          ))}
        </div>
        <span className={cn("w-16 text-right text-xs font-semibold", password ? level.text : "text-subtle")}>{password ? level.label : "—"}</span>
      </div>
      <ul className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
        {rules.map((r) => (
          <li key={r.text} className={cn("flex items-center gap-1.5 transition-colors duration-150", r.ok ? "text-foreground" : "text-subtle")}>
            <span
              className={cn(
                "flex size-4 items-center justify-center rounded-full transition-colors duration-150",
                r.ok ? "bg-success/20 text-[color-mix(in_oklch,var(--chart-4)_70%,var(--foreground))]" : "bg-foreground/6",
              )}
              aria-hidden
            >
              {r.ok ? <Check className="size-2.5" strokeWidth={3} /> : <X className="size-2.5" strokeWidth={3} />}
            </span>
            {r.text}
            <span className="sr-only">{r.ok ? "— done" : "— not yet"}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
