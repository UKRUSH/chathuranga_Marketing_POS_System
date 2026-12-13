"use client";

import { Toaster as Sonner } from "sonner";

export function Toaster() {
  return (
    <Sonner
      position="top-right"
      closeButton
      toastOptions={{
        classNames: {
          toast: "glass-strong! rounded-2xl! text-foreground! font-sans! border-glass-border!",
          description: "text-subtle!",
          closeButton: "bg-background! border-glass-border! text-foreground!",
        },
      }}
    />
  );
}
