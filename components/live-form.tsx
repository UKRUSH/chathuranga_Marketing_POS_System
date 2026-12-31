"use client";

import { useEffect, useRef, useState, useTransition, type ComponentProps } from "react";
import { useRouter } from "next/navigation";

/** Typing waits this long before the list updates. */
const TEXT_DELAY = 350;
const SEARCH_TYPES = new Set(["text", "search"]);

type Field = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

/**
 * A GET filter form whose search box searches as you type: the list updates after a short
 * pause (no need to press Apply). The other filters (selects, dates) still wait for the form's
 * Apply button; Enter applies at once. Like a normal submit, empty fields are left out of the
 * URL and the page number resets. When a link changes the filters (e.g. "Clear filters"), the
 * fields are reset to match the new URL.
 */
export function LiveForm({ action, className, children, ...rest }: Omit<ComponentProps<"form">, "action" | "onChange" | "onSubmit" | "method"> & { action: string }) {
  const router = useRouter();
  const ref = useRef<HTMLFormElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [pending, start] = useTransition();
  const [resetKey, setResetKey] = useState(0);
  /** Query string of the last search this form applied (null once the URL moved elsewhere). */
  const applied = useRef<string | null>(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  function apply() {
    clearTimeout(timer.current);
    timer.current = undefined;
    const form = ref.current;
    if (!form) return;
    const [path, hash] = action.split("#");
    const params = new URLSearchParams();
    for (const [name, value] of new FormData(form)) {
      if (typeof value === "string" && value.trim() !== "") params.append(name, value.trim());
    }
    const url = (params.size ? `${path}?${params}` : path) + (hash ? `#${hash}` : "");
    applied.current = params.toString();
    if (url === window.location.pathname + window.location.search + window.location.hash) return;
    start(() => router.replace(url, { scroll: false }));
  }

  function changed(target: EventTarget) {
    const field = target as Field;
    if (!field.name || field.form !== ref.current) return;
    // Only the search box applies by itself; other filters wait for Apply.
    if (!(field instanceof HTMLInputElement && SEARCH_TYPES.has(field.type))) return;
    clearTimeout(timer.current);
    // Clearing the box shows everything again at once.
    if (field.value.trim() === "") apply();
    else timer.current = setTimeout(apply, TEXT_DELAY);
  }

  // After the page updates: if the URL no longer matches the fields (a link changed the
  // filters, or back / forward), reset the fields to the new values. Never while typing.
  useEffect(() => {
    const form = ref.current;
    if (!form || pending || timer.current) return;
    const url = new URLSearchParams(window.location.search);
    // The page this form just asked for: the fields are what the user typed — keep them (and focus).
    if (applied.current !== null && url.toString() === applied.current) return;
    applied.current = null;
    const names = new Set([...form.elements].flatMap((el) => ((el as Field).name ? [(el as Field).name] : [])));
    const mine = new FormData(form);
    for (const name of names) {
      const have = mine.getAll(name).map((v) => String(v).trim()).filter(Boolean).join("\n");
      const want = url.getAll(name).join("\n");
      if (have === want) continue;
      // A select left on its first option while the URL has no value for it is a match too.
      const el = form.elements.namedItem(name);
      if (el instanceof HTMLSelectElement && !want && el.selectedIndex === 0) continue;
      setResetKey((k) => k + 1);
      return;
    }
  }, [children, pending]);

  return (
    <form
      {...rest}
      key={resetKey}
      ref={ref}
      action={action}
      role={rest.role ?? "search"}
      aria-busy={pending || undefined}
      className={className}
      onChange={(e) => changed(e.target)}
      onSubmit={(e) => {
        e.preventDefault();
        apply();
      }}
    >
      {children}
    </form>
  );
}
