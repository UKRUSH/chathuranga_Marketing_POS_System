"use client";

import { Toaster as Sonner } from "sonner";

export function Toaster() {
  return (
    <Sonner
      position="top-right"
      closeButton
      toastOptions={{
        classNames: {
          toast: "surface-raised! rounded-xl! text-foreground! font-sans! border-border!",
          description: "text-subtle!",
          closeButton: "bg-background! border-border! text-foreground!",
        },
      }}
    />
  );
}
