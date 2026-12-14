"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Modal built on the native <dialog> element: focus trapping, Esc to close and the
 * inert background come from the browser.
 */
export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  className,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
    // Next.js keeps recently visited pages mounted but hidden; a modal left open there would stay
    // in the browser's top layer and block the new page. Hiding runs this cleanup, so close it.
    return () => {
      if (dialog.open) dialog.close();
    };
  }, [open]);

  return (
    <dialog
      ref={ref}
      // The close event is async. In development, Strict Mode mounts effects twice (open → cleanup
      // closes → open again), so the cleanup's close event arrives after the dialog has reopened;
      // passing it on would unmount dialogs that are rendered only while open. Ignore it then.
      onClose={() => {
        if (!ref.current?.open) onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className={cn(
        "surface-raised m-auto w-[calc(100%-2rem)] max-w-md rounded-xl p-0 text-foreground backdrop:bg-slate-950/45 open:animate-in",
        className,
      )}
    >
      <div className="grid gap-5 p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="grid gap-1">
            <h2 className="text-lg font-bold tracking-tight">{title}</h2>
            {description && <p className="text-sm text-subtle">{description}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="-m-1 flex size-8 shrink-0 items-center justify-center rounded-lg text-subtle hover:bg-accent hover:text-accent-foreground focus-visible:ring-3 focus-visible:ring-ring/40 focus-visible:outline-none"
            aria-label="Close"
          >
            <X className="size-4" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
